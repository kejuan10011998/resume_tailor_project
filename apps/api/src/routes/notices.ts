import type { FastifyInstance } from 'fastify';
import { prisma } from 'database';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';

/** Dashboard notices + per-user read state (bell badge, modal). */
export default async function noticesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/notices', async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const notices = await prisma.dashboardNotice.findMany({
      where: { published: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (notices.length === 0) {
      return reply.send({ notices: [], unreadCount: 0 });
    }

    const readRows = await prisma.dashboardNoticeRead.findMany({
      where: {
        userId,
        noticeId: { in: notices.map((n) => n.id) },
      },
      select: { noticeId: true },
    });
    const readSet = new Set(readRows.map((r) => r.noticeId));

    const withRead = notices.map((n) => ({
      ...n,
      read: readSet.has(n.id),
    }));
    const unreadCount = withRead.filter((n) => !n.read).length;

    return reply.send({ notices: withRead, unreadCount });
  });

  app.post<{ Body: { noticeIds?: string[] } }>('/notices/mark-read', async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const raw = request.body?.noticeIds;
    const ids = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
    if (ids.length === 0) {
      return reply.status(400).send({ error: 'noticeIds must be a non-empty array' });
    }

    const valid = await prisma.dashboardNotice.findMany({
      where: { id: { in: ids }, published: true },
      select: { id: true },
    });
    const validIds = valid.map((v) => v.id);
    if (validIds.length === 0) {
      return reply.send({ ok: true, marked: 0 });
    }

    await prisma.dashboardNoticeRead.createMany({
      data: validIds.map((noticeId) => ({ userId, noticeId })),
      skipDuplicates: true,
    });

    return reply.send({ ok: true, marked: validIds.length });
  });
}
