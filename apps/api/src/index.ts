import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import RedisModule from 'ioredis';
import authRoutes from './routes/auth.js';
import templatesRoutes from './routes/templates.js';
import usageRoutes from './routes/usage.js';
import generateResumeRoutes from './routes/generateResume.js';
import resumesRoutes from './routes/resumes.js';
import tailorRoutes from './routes/tailor.js';
import { jobsRoutes } from './routes/jobs.js';
import adminRoutes from './routes/admin.js';
import billingRoutes from './routes/billing.js';
import depositRoutes from './routes/deposit.js';
import meRoutes from './routes/me.js';
import noticesRoutes from './routes/notices.js';
import { prisma } from 'database';
import { startSubscriptionRenewalScheduler } from './services/subscriptionRenewal.js';

const app = Fastify({ logger: true });

type RedisLike = {
  status?: string;
  connect: () => Promise<unknown>;
  ping: () => Promise<string>;
  on: (event: 'error', cb: () => void) => void;
};

let redisClient: RedisLike | null = null;

function getRedisClient(): RedisLike | null {
  if (redisClient) return redisClient;
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;

  const RedisCtor =
    RedisModule as unknown as { new (url: string, opts: Record<string, unknown>): RedisLike };
  redisClient = new RedisCtor(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
  });
  redisClient.on('error', () => {
    // Health route will report current status; ignore event noise here.
  });
  return redisClient;
}

async function checkRedis(): Promise<string> {
  const client = getRedisClient();
  if (!client) return 'REDIS_URL_NOT_SET';

  try {
    if (client.status !== 'ready') {
      await client.connect();
    }
    return await client.ping();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return `ERROR:${message}`;
  }
}

async function main() {
  await app.register(cors, { origin: true });

  app.get('/health', async () => ({ ok: true, service: 'aicraftrp-resume-api' }));
  app.get('/redis-health', async () => {
    const value = await checkRedis();
    return { ok: value === 'PONG', value };
  });

  await app.register(authRoutes, { prefix: '/api' });
  await app.register(templatesRoutes, { prefix: '/api' });
  await app.register(resumesRoutes, { prefix: '/api' });
  await app.register(usageRoutes, { prefix: '/api' });
  await app.register(generateResumeRoutes, { prefix: '/api' });
  await app.register(tailorRoutes, { prefix: '/api' });
  await app.register(jobsRoutes, { prefix: '/api' });
  await app.register(billingRoutes, { prefix: '/api' });
  await app.register(depositRoutes, { prefix: '/api' });
  await app.register(meRoutes, { prefix: '/api' });
  await app.register(noticesRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api' });

  // Ensure three built-in templates exist (shared across all users).
  await prisma.template.upsert({
    where: { id: 'builtin-modern' },
    update: {},
    create: {
      id: 'builtin-modern',
      userId: null,
      name: 'Modern',
      schema: {
        sections: [
          { id: 'header', type: 'header', label: 'Header', order: 0, visible: true },
          { id: 'summary', type: 'summary', label: 'Summary', order: 1, visible: true },
          { id: 'experience', type: 'experience', label: 'Experience', order: 2, visible: true },
          { id: 'education', type: 'education', label: 'Education', order: 3, visible: true },
          { id: 'skills', type: 'skills', label: 'Skills', order: 4, visible: true },
        ],
        style: {
          fontFamily: 'Inter',
          fontSize: 11,
          primaryColor: '#2563eb',
          secondaryColor: '#0f172a',
          spacing: 8,
          layout: 'single-column',
        },
        layoutConfig: {
          pageMargin: 32,
          columnGap: 24,
          leftColumnWidthPct: 62,
        },
      },
    },
  });

  await prisma.template.upsert({
    where: { id: 'builtin-compact' },
    update: {},
    create: {
      id: 'builtin-compact',
      userId: null,
      name: 'Compact',
      schema: {
        sections: [
          { id: 'header', type: 'header', label: 'Header', order: 0, visible: true },
          { id: 'experience', type: 'experience', label: 'Experience', order: 1, visible: true },
          { id: 'education', type: 'education', label: 'Education', order: 2, visible: true },
          { id: 'skills', type: 'skills', label: 'Skills', order: 3, visible: true },
        ],
        style: {
          fontFamily: 'System',
          fontSize: 10,
          primaryColor: '#111827',
          secondaryColor: '#111827',
          spacing: 6,
          layout: 'single-column',
        },
        layoutConfig: {
          pageMargin: 24,
          columnGap: 20,
          leftColumnWidthPct: 62,
        },
      },
    },
  });

  await prisma.template.upsert({
    where: { id: 'builtin-two-column' },
    update: {},
    create: {
      id: 'builtin-two-column',
      userId: null,
      name: 'Two column',
      schema: {
        sections: [
          { id: 'header', type: 'header', label: 'Header', order: 0, visible: true },
          { id: 'summary', type: 'summary', label: 'Summary', order: 1, visible: true },
          { id: 'experience', type: 'experience', label: 'Experience', order: 2, visible: true },
          { id: 'education', type: 'education', label: 'Education', order: 3, visible: true },
          { id: 'skills', type: 'skills', label: 'Skills', order: 4, visible: true },
        ],
        style: {
          fontFamily: 'Inter',
          fontSize: 11,
          primaryColor: '#0f766e',
          secondaryColor: '#0f172a',
          spacing: 8,
          layout: 'two-column',
        },
        layoutConfig: {
          pageMargin: 32,
          columnGap: 28,
          leftColumnWidthPct: 64,
        },
      },
    },
  });

  const port = Number(process.env.PORT) || 8080;
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`API listening on http://0.0.0.0:${port}`);
  startSubscriptionRenewalScheduler();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
