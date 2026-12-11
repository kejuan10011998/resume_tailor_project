#!/usr/bin/env node

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function runPrisma(args) {
  const result = spawnSync('npx', ['prisma', ...args, '--schema=./prisma/schema.prisma'], {
    cwd: pkgRoot,
    shell: process.platform === 'win32',
    env: process.env,
    encoding: 'utf-8',
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) console.error(result.error);
  return result;
}

function outputOf(result) {
  return `${result.stdout || ''}\n${result.stderr || ''}`;
}

if (!process.env.DATABASE_URL?.trim()) {
  console.error('DATABASE_URL is not set. Railway must provide it before migrations can run.');
  process.exit(1);
}

let result = runPrisma(['migrate', 'deploy']);
if ((result.status ?? 1) === 0) process.exit(0);

const failed = outputOf(result).match(/The `([^`]+)` migration .* failed/);
if (failed && /P3009/.test(outputOf(result))) {
  const name = failed[1];
  console.error(`\nClearing failed migration ${name} so it can be applied again...\n`);
  const resolved = runPrisma(['migrate', 'resolve', '--rolled-back', name]);
  if ((resolved.status ?? 1) !== 0) process.exit(resolved.status ?? 1);
  result = runPrisma(['migrate', 'deploy']);
}

process.exit(result.status ?? 1);
