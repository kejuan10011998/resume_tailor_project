import { FastifyInstance } from 'fastify';
import { prisma } from 'database';
import { requireAuth, AuthenticatedRequest } from '../middleware/requireAuth.js';

export default async function templatesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/templates', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const scope = (request.query as { scope?: string } | undefined)?.scope ?? 'mine';
    const where =
      scope === 'all'
        ? {
            OR: [{ userId: null }, { userId: user.sub }],
          }
        : { userId: user.sub };
    const templates = await prisma.template.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
    });
    return reply.send({ templates });
  });

  app.get<{ Params: { id: string } }>('/templates/:id', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;
    const template = await prisma.template.findFirst({
      where: { id, userId: user!.sub },
    });
    if (!template) return reply.status(404).send({ error: 'Template not found' });
    return reply.send(template);
  });

  app.post<{
    Body: { name: string; schema: Record<string, unknown> };
  }>('/templates', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { name, schema } = request.body ?? {};
    if (!name?.trim() || schema === undefined) {
      return reply.status(400).send({ error: 'name and schema are required' });
    }
    const existingWithSameName = await prisma.template.findFirst({
      where: { userId: user!.sub, name: name.trim() },
    });
    if (existingWithSameName) {
      return reply
        .status(409)
        .send({ error: 'You already have a template with this name.' });
    }
    const template = await prisma.template.create({
      data: {
        userId: user!.sub,
        name: name.trim(),
        schema: schema as object,
      },
    });
    return reply.status(201).send(template);
  });

  app.patch<{
    Params: { id: string };
    Body: { name?: string; schema?: Record<string, unknown> };
  }>('/templates/:id', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;
    const existing = await prisma.template.findFirst({
      where: { id, userId: user!.sub },
    });
    if (!existing) return reply.status(404).send({ error: 'Template not found' });
    const { name, schema } = request.body ?? {};
    const nextName = name?.trim();
    if (nextName && nextName !== existing.name) {
      const conflict = await prisma.template.findFirst({
        where: {
          userId: user!.sub,
          name: nextName,
          NOT: { id },
        },
      });
      if (conflict) {
        return reply
          .status(409)
          .send({ error: 'You already have a template with this name.' });
      }
    }
    const template = await prisma.template.update({
      where: { id },
      data: {
        ...(name !== undefined && { name: nextName }),
        ...(schema !== undefined && { schema: schema as object }),
      },
    });
    return reply.send(template);
  });

  app.delete<{ Params: { id: string } }>('/templates/:id', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;
    const existing = await prisma.template.findFirst({
      where: { id, userId: user!.sub },
    });
    if (!existing) return reply.status(404).send({ error: 'Template not found' });
    await prisma.template.delete({ where: { id } });
    return reply.status(204).send();
  });
}
