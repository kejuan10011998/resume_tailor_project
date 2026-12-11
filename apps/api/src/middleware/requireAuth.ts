import { FastifyRequest, FastifyReply } from 'fastify';
import { prisma } from 'database';
import { verifyToken, getBearerToken } from '../lib/auth.js';
import { JwtPayload } from '../lib/auth.js';
import { shouldVerifyEmail } from '../lib/emailVerificationPolicy.js';

export interface AuthenticatedRequest extends FastifyRequest {
  user?: JwtPayload;
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  // Prefer Authorization header, but also allow ?token=... query param for download URLs
  let token = getBearerToken(request.headers.authorization);

  if (!token) {
    const q = (request.query as any) || {};
    if (typeof q.token === 'string' && q.token.trim()) {
      token = q.token.trim();
    }
  }

  if (!token) {
    return reply.status(401).send({ error: 'Missing or invalid Authorization header' });
  }

  const payload = verifyToken(token);
  if (!payload) {
    return reply.status(401).send({ error: 'Invalid or expired token' });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { bannedAt: true, emailVerifiedAt: true },
  });
  if (!user) {
    return reply.status(401).send({ error: 'Invalid or expired token' });
  }
  if (user.bannedAt) {
    return reply.status(403).send({ error: 'Account is banned. Contact support.', code: 'ACCOUNT_BANNED' });
  }
  if (shouldVerifyEmail() && !user.emailVerifiedAt) {
    return reply.status(403).send({
      error: 'Please verify your email to continue.',
      code: 'EMAIL_NOT_VERIFIED',
    });
  }

  (request as AuthenticatedRequest).user = payload;
}
