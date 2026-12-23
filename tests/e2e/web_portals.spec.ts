import { expect, test } from '@playwright/test';
import { spawn, ChildProcess } from 'child_process';
import path from 'path';

const root = path.resolve(__dirname, '../..');
const procs: ChildProcess[] = [];

async function waitForUrl(url: string, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test.describe('Admin Portal & Super Admin CRM Web E2E', () => {
  test.beforeAll(async () => {
    const backend = spawn('npm', ['run', 'dev'], {
      cwd: path.join(root, 'demo_backend'),
      shell: true,
      stdio: 'ignore',
    });
    const admin = spawn('npm', ['run', 'dev'], {
      cwd: path.join(root, 'admin_portal'),
      shell: true,
      stdio: 'ignore',
    });
    const crm = spawn('npm', ['run', 'dev'], {
      cwd: path.join(root, 'super_admin_crm'),
      shell: true,
      stdio: 'ignore',
    });
    procs.push(backend, admin, crm);

    await Promise.all([
      waitForUrl('http://localhost:4000/health'),
      waitForUrl('http://localhost:5173'),
      waitForUrl('http://localhost:5174'),
    ]);
  });

  test.afterAll(() => {
    for (const p of procs) {
      try {
        p.kill();
      } catch {
        // ignore
      }
    }
  });

  test('Kolkata Admin logs in and sees Kolkata Central Overview', async ({ page }) => {
    await page.goto('http://localhost:5173');
    await page.getByRole('button', { name: 'Kolkata Central' }).click();
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Kolkata Central Overview')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Live Sync')).toBeVisible({ timeout: 10000 });
  });

  test('Super Admin CRM logs in and sees all 3 hubs', async ({ page }) => {
    await page.goto('http://localhost:5174');
    await page.getByRole('button', { name: /Fill Demo Super Admin/i }).click();
    await page.getByRole('button', { name: 'Sign In to Global CRM' }).click();
    await expect(page.getByText('Global Ecosystem Overview')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('cell', { name: 'Kolkata Central' }).first()).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Howrah Hub' }).first()).toBeVisible();
    await expect(page.getByRole('cell', { name: 'North 24 Parganas' }).first()).toBeVisible();
  });
});
