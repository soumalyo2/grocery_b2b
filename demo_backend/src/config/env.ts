import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const DEV_FALLBACK_JWT_SECRET = 'bulk-grocery-demo-dev-secret-2026';

function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    if (!configured || configured === DEV_FALLBACK_JWT_SECRET || configured.length < 32) {
      throw new Error(
        '[env] FATAL: JWT_SECRET must be set to a strong secret (>= 32 chars, not the dev fallback) when NODE_ENV=production.'
      );
    }
    return configured;
  }

  if (!configured) {
    console.warn('[env] WARNING: JWT_SECRET is not set; using development fallback secret.');
    return DEV_FALLBACK_JWT_SECRET;
  }

  return configured;
}

export const env = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: resolveJwtSecret(),
  dbPath: path.resolve(
    process.cwd(),
    process.env.SQLITE_DB_PATH || path.join(__dirname, '../../data/bulk_grocery_demo.sqlite')
  ),
  corsOrigin: process.env.CORS_ORIGIN || '*',
};
