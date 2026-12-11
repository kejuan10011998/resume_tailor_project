
#!/usr/bin/env node

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const pkgRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '..'
);

const result = spawnSync(
  'npx',
  [
    'prisma',
    'migrate',
    'deploy',
    '--schema=./prisma/schema.prisma'
  ],
  {
    cwd: pkgRoot,
    shell: process.platform === 'win32',
    env: process.env,
    stdio: 'inherit',
  }
);

if (result.error) console.error(result.error);

process.exit(result.status ?? 1);
