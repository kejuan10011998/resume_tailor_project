import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthenticatedRequest } from './requireAuth.js';

function parseCsvEnv(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

const adminEmails = parseCsvEnv(process.env.ADMIN_EMAILS);

export function isAdminEmail(email: string | undefined): boolean {
  if (!email) return false;
  return adminEmails.has(email.trim().toLowerCase());
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { user } = request as AuthenticatedRequest;
  if (!user?.email || !isAdminEmail(user.email)) {
    return reply.status(403).send({ error: 'Admin access required' });
  }
}

