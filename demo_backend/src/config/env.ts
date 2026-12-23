import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: process.env.JWT_SECRET || 'bulk-grocery-demo-dev-secret-2026',
  dbPath: path.resolve(
    process.cwd(),
    process.env.SQLITE_DB_PATH || path.join(__dirname, '../../data/bulk_grocery_demo.sqlite')
  ),
  corsOrigin: process.env.CORS_ORIGIN || '*',
};
