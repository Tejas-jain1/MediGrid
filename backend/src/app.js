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
  if (!origin) return true; // server-to-server, curl, or same-origin requests without Origin header
  const allowedStatic = new Set([
    env.frontendOrigin,
    ...env.allowedOrigins,
    ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
  ]);
  if (allowedStatic.has(origin)) return true;
  if (/^https:\/\/medigrid[a-z0-9-]*\.vercel\.app$/i.test(origin)) return true;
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
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '100kb' }));
app.use('/api', apiLimiter);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'MediGrid 2.0 API',
    ...getDataSourceStatus(),
    supabaseConfigured: hasSupabaseConfig,
    geminiConfigured: hasGeminiConfig,
    environment: process.env.VERCEL ? 'vercel' : env.nodeEnv,
    timestamp: new Date().toISOString(),
  });
});

// Authentication & User Management
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);

// Requirements, Surplus Offers, Exchange Workflow, Real-Time Notifications & Audit Logs
app.use('/api/requirements', requirementsRoutes);
app.use('/api/offers', offersRoutes);
app.use('/api/exchanges', exchangesRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/audit', auditRoutes);

// Core Inventory, Expiry, Consumption, Forecasting, Redistribution & AI Routes
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/phcs', phcsRoutes);
app.use('/api/medicines', medicinesRoutes);
app.use('/api/batches', batchesRoutes);
app.use('/api/expiry', expiryRoutes);
app.use('/api/consumption', consumptionRoutes);
app.use('/api/forecasts', forecastsRoutes);
app.use('/api/redistributions', redistributionsRoutes);
app.use('/api/ai', aiRoutes);

app.use((err, req, res, next) => {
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
  if (env.nodeEnv === 'production' && status >= 500) {
    console.error('[MediGrid Error]', err);
    return res.status(status).json({ error: 'Service temporarily unavailable. Please try again.' });
  }
  if (status >= 500) console.error('[MediGrid Error]', err);
  return res.status(status).json({ error: message });
});

export default app;
