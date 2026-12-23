import { createApp } from './app';
import { env } from './config/env';
import { runMigrations } from './database/migrate';
import { runSeed } from './database/seed';

runMigrations();
runSeed();

const app = createApp();

app.listen(env.port, env.host, () => {
  console.log(`[demo_backend] Listening on http://${env.host}:${env.port}`);
});
