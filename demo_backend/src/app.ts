import express from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import { env } from './config/env';
import { authRouter } from './routes/authRoutes';
import { customerRouter } from './routes/customerRoutes';
import { adminRouter } from './routes/adminRoutes';
import { superAdminRouter } from './routes/superAdminRoutes';
import { eventsRouter } from './routes/eventsRoutes';
import { invoiceRouter } from './routes/invoiceRoutes';
import { inventoryRouter } from './routes/inventoryRoutes';
import { AppError } from './services/authService';

export function createApp() {
  const app = express();

  app.use(cors({ origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',') }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'bulk-grocery-demo-backend', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/customer', customerRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/super-admin', superAdminRouter);
  app.use('/api/v1/super-admin', superAdminRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/v1/invoices', invoiceRouter);
  app.use('/api/inventory', inventoryRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: err.errors[0]?.message || 'Validation failed',
        details: err.errors,
      });
      return;
    }
    console.error('[Unhandled Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
