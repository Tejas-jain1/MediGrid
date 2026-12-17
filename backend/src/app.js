import express from 'express';
import cors from 'cors';
import { env, hasGeminiConfig, hasSupabaseConfig } from './config/env.js';
import { getDataSourceStatus } from './db/repository.js';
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
import forecastsRoutes from './routes/forecasts.js';
import redistributionsRoutes from './routes/redistributions.js';
import aiRoutes from './routes/ai.js';

const app = express();

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'MediGrid 2.0 API',
    ...getDataSourceStatus(),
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

// Core Inventory, Expiry, Forecasting, Redistribution & AI Routes
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/phcs', phcsRoutes);
app.use('/api/medicines', medicinesRoutes);
app.use('/api/batches', batchesRoutes);
app.use('/api/expiry', expiryRoutes);
app.use('/api/forecasts', forecastsRoutes);
app.use('/api/redistributions', redistributionsRoutes);
app.use('/api/ai', aiRoutes);

app.use((err, req, res, next) => {
  console.error('[MediGrid Error]', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  });
});

export default app;
