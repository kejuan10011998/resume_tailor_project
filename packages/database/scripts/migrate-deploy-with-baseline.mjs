#!/usr/bin/env node
/**
 * Runs `prisma migrate deploy`. If the DB was previously managed with `db push` (no
 * `_prisma_migrations` history), Prisma returns P3005 ("schema is not empty").
 * We then mark every migration **before** the referral rollout as already applied
 * (they match your current schema), and run `migrate deploy` again so only
 * `20260402140000_*` and later SQL runs.
 *
 * New migrations dated after `20260402140000` are never baseline-marked; they deploy normally.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(__dirname, '..');
const migrationsDir = join(pkgRoot, 'prisma/migrations');

/** First migration that adds referral columns; must match folder name timestamp prefix. */ 
const REFERRAL_ROLLOUT_TS = '20260402140000';

function runPrisma(args) {
  return spawnSync('npx', ['prisma', ...args], {
    cwd: pkgRoot,
    encoding: 'utf-8',
    shell: process.platform === 'win32',
    env: process.env,
    stdio: ['inherit', 'pipe', 'pipe'],
  });
}

function listMigrationDirs() {
  return readdirSync(migrationsDir)
    .filter((n) => {
      const p = join(migrationsDir, n);
      return statSync(p).isDirectory() && /^\d{14}_/.test(n);
    })
    .sort();
}

/** Migrations strictly before referral feature — safe to mark applied when DB came from `db push`. */
function migrationTimestampsBeforeReferral(name) {
  const ts = name.slice(0, 14);
  return ts < REFERRAL_ROLLOUT_TS;
}

function baselinePreReferral() {
  const dirs = listMigrationDirs().filter(migrationTimestampsBeforeReferral);
  for (const name of dirs) {
    const r = runPrisma(['migrate', 'resolve', '--applied', name, '--schema=./prisma/schema.prisma']);
    const combined = `${r.stdout || ''}${r.stderr || ''}`;
    if (r.status === 0) {
      console.log(`Marked applied: ${name}`);
      continue;
    }
    if (/already\s+recorded|already\s+been\s+applied|P3008/i.test(combined)) {
      console.log(`(skip) ${name}: already in migration history`);
      continue;
    }
    console.error(combined);
    process.exit(r.status ?? 1);
  }
}

function migrateDeploy() {
  return runPrisma(['migrate', 'deploy', '--schema=./prisma/schema.prisma']);
}

let r = migrateDeploy();
let out = `${r.stdout || ''}${r.stderr || ''}`;
if (r.status === 0) {
  console.log(out.trim());
  process.exit(0);
}

if (out.includes('P3005') || /schema is not empty|non-empty/i.test(out)) {
  console.error(
    '\n[P3005] Database has tables but no Prisma migration history (common after `db push`).\n' +
      'Baselining migrations before ' +
      REFERRAL_ROLLOUT_TS +
      ', then applying pending migrations…\n',
  );
  baselinePreReferral();
  r = migrateDeploy();
  out = `${r.stdout || ''}${r.stderr || ''}`;
  console.log(out.trim());
  process.exit(r.status ?? 1);
}

console.error(out);
process.exit(r.status ?? 1);
