import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required for Prisma client');
}

const adapter = new PrismaPg({ connectionString });

export const prisma = new PrismaClient({ adapter });
export { PrismaClient };
export * from './generated/prisma/client.js';
