#!/usr/bin/env node
/**
 * Run prisma db push with retries to work around Windows EBUSY when
 * the engine binary is being written and locked by antivirus/sync.
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';

const schemaPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../packages/database/prisma/schema.prisma'
);

function run(cmd, args, env = { ...process.env }) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, {
      stdio: 'inherit',
      shell: true,
      env,
      cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
    });
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Exit ${code}`))));
    p.on('error', reject);
  });
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const maxAttempts = 4;
const delayMs = 3000;

for (let attempt = 1; attempt <= maxAttempts; attempt++) {
  try {
    if (attempt > 1) {
      console.log(`\nRetry ${attempt}/${maxAttempts} in ${delayMs / 1000}s...`);
      await sleep(delayMs);
    }
    await run('npx', ['prisma', 'db', 'push', '--accept-data-loss', '--schema', schemaPath]);
    console.log('Done.');
    process.exit(0);
  } catch (e) {
    if (attempt === maxAttempts) {
      console.error('\nFailed after', maxAttempts, 'attempts. Try: close all terminals, add project folder to Windows Defender exclusions, then run again.');
      process.exit(1);
    }
    console.warn('Attempt failed (often EBUSY on Windows).');
  }
}
