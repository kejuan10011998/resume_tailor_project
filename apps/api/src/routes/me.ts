import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { prisma } from 'database';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';

const SALT_ROUNDS = 10;

export default async function meRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/me', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const row = await prisma.user.findUnique({
      where: { id: user.sub },
      select: { id: true, email: true, name: true, referralCode: true, importantClient: true },
    });
    if (!row) return reply.status(404).send({ error: 'User not found' });
    return reply.send({
      id: row.id,
      email: row.email,
      name: row.name ?? '',
      referralCode: row.referralCode,
      importantClient: Boolean(row.importantClient),
    });
  });

  app.patch<{
    Body: { name?: string; currentPassword?: string; newPassword?: string };
  }>('/me', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const { name, currentPassword, newPassword } = request.body ?? {};
    const updates: { name?: string | null; passwordHash?: string } = {};

    if (typeof name === 'string') {
      updates.name = name.trim() || null;
    }

    if (typeof newPassword === 'string' && newPassword.trim()) {
      if (!currentPassword?.trim()) {
        return reply.status(400).send({ error: 'Current password is required to set a new password' });
      }
      const row = await prisma.user.findUnique({
        where: { id: user.sub },
        select: { passwordHash: true },
      });
      if (!row || !(await bcrypt.compare(currentPassword.trim(), row.passwordHash))) {
        return reply.status(400).send({ error: 'Current password is incorrect' });
      }
      updates.passwordHash = await bcrypt.hash(newPassword.trim(), SALT_ROUNDS);
    }

    if (Object.keys(updates).length === 0) {
      return reply.status(400).send({ error: 'No updates provided' });
    }

    const updated = await prisma.user.update({
      where: { id: user.sub },
      data: updates,
      select: { id: true, email: true, name: true, referralCode: true },
    });
    return reply.send({
      id: updated.id,
      email: updated.email,
      name: updated.name ?? '',
      referralCode: updated.referralCode,
    });
  });
}
