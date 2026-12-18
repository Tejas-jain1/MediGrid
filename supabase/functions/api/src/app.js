import express from 'express';
import cors from 'cors';
import { env, hasGeminiConfig, hasSupabaseConfig } from './config/env.js';
import { getDataSourceStatus } from './db/repository.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import requirementsRoutes from './routes/requirements.js';
import offersRoutes from './routes/offers.js';
import exchangesRoutes from './routes/exchanges.js';
import notificationsRoutes from './routes/notifications.js';
import auditRoutes from './routes/audit.js';
import dashboardRoutes from './routes/dashboard.js';
import phcsRoutes from './routes/phcs.js';
import medicinesRoutes from './routes/medicines.js';
import batchesRoutes from './routes/batches.js';
import expiryRoutes from './routes/expiry.js';
import consumptionRoutes from './routes/consumption.js';
import forecastsRoutes from './routes/forecasts.js';
import redistributionsRoutes from './routes/redistributions.js';
import aiRoutes from './routes/ai.js';

const app = express();

function isOriginAllowed(origin) {
  if (!origin) return true;
  const allowedStatic = new Set([
    env.frontendOrigin,
    ...env.allowedOrigins,
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
  ]);
  if (allowedStatic.has(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  return false;
}

app.set('trust proxy', 1);

app.use(
  cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin)) return callback(null, true);
      const err = new Error(`CORS policy blocked origin: ${origin}`);
      err.status = 403;
      return callback(err);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'apikey', 'x-client-info'],
  })
);

app.use(express.json({ limit: '100kb' }));

const apiRouter = express.Router();
apiRouter.use(apiLimiter);

apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'MediGrid 2.0 Supabase Edge API',
    ...getDataSourceStatus(),
    supabaseConfigured: hasSupabaseConfig,
    geminiConfigured: hasGeminiConfig,
    environment: 'supabase_edge',
    timestamp: new Date().toISOString(),
  });
});

apiRouter.use('/auth', authRoutes);
apiRouter.use('/users', usersRoutes);
apiRouter.use('/requirements', requirementsRoutes);
apiRouter.use('/offers', offersRoutes);
apiRouter.use('/exchanges', exchangesRoutes);
apiRouter.use('/notifications', notificationsRoutes);
apiRouter.use('/audit', auditRoutes);
apiRouter.use('/dashboard', dashboardRoutes);
apiRouter.use('/phcs', phcsRoutes);
apiRouter.use('/medicines', medicinesRoutes);
apiRouter.use('/batches', batchesRoutes);
apiRouter.use('/expiry', expiryRoutes);
apiRouter.use('/consumption', consumptionRoutes);
apiRouter.use('/forecasts', forecastsRoutes);
apiRouter.use('/redistributions', redistributionsRoutes);
apiRouter.use('/ai', aiRoutes);

// Supabase Edge Functions route requests under /<function-name>/... (i.e. /api/...)
app.use('/api', apiRouter);
app.use('/', apiRouter);

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload exceeds 100KB limit.' });
  }
  const pgCode = err?.code;
  let status = err?.status || 500;
  let message = err?.message || 'Internal server error';
  if (pgCode === '23505') {
    status = 409;
    message = 'Duplicate record violates unique constraint.';
  } else if (pgCode === '23503' || pgCode === '23514' || pgCode === '22P02') {
    status = 400;
    message = 'Request violates database integrity constraints.';
  }
  if (status >= 500) console.error('[MediGrid Edge Error]', err);
  return res.status(status).json({ error: message });
});

export default app;
