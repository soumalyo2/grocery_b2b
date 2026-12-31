import express from 'express';
import path from 'node:path';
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
import { uploadRouter } from './routes/uploadRoutes';
import { hubRouter, staffRouter } from './routes/staffRoutes';
import {
  allocationRouter,
  grnRouter,
  networkStockRouter,
  stockMovementRouter,
  truckLoadRouter,
} from './routes/truckRoutes';
import { dueRouter } from './routes/dueRoutes';
import { customerHubRouter } from './routes/customerHubRoutes';
import { warehouseMapRouter } from './routes/warehouseMapRoutes';
import { AppError } from './services/authService';

export function createApp() {
  const app = express();

  app.use(cors({ origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',') }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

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
  app.use('/api/uploads', uploadRouter);
  app.use('/api/staff', staffRouter);
  app.use('/api/hub', hubRouter);
  app.use('/api/truck-loads', truckLoadRouter);
  app.use('/api/allocations', allocationRouter);
  app.use('/api/grns', grnRouter);
  app.use('/api/network-stock', networkStockRouter);
  app.use('/api/stock-movements', stockMovementRouter);
  app.use('/api/customers', customerHubRouter);
  app.use('/api/dues', dueRouter);
  app.use('/api/warehouse-map', warehouseMapRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.details ? err.details : {}),
      });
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
