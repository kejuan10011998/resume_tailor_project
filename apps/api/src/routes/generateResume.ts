import { FastifyInstance } from 'fastify';
import { requireAuth, AuthenticatedRequest } from '../middleware/requireAuth.js';

export default async function generateResumeRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.post<{
    Body: { templateId: string; resumeIds?: string[]; jdLinks: string[] };
  }>('/generate-resume', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const { templateId, jdLinks } = request.body ?? {};
    if (!templateId?.trim() || !Array.isArray(jdLinks) || jdLinks.length === 0) {
      return reply.status(400).send({
        error: 'templateId and non-empty jdLinks array are required',
      });
    }
    // TODO: enqueue job, return jobId; worker will process and store results
    return reply.status(202).send({
      jobId: `job-${Date.now()}`,
      status: 'pending',
      message: 'Generation queued; poll for results or use webhooks when implemented.',
    });
  });
}
