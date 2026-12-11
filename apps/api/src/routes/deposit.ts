import type { FastifyInstance } from 'fastify';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { createDeposit, verifyDepositByTxHash, listDeposits, getDepositConfig, DepositError } from '../services/deposit.js';

export default async function depositRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  /** Get deposit wallet and network info (for UI). Uses Admin Payment contract address when set. */
  app.get('/deposit/config', async (_request, reply) => {
    const config = await getDepositConfig();
    if (!config) return reply.status(503).send({ error: 'Deposit not configured. Set Payment contract address in Admin Billing or DEPOSIT_WALLET in env.', code: 'NOT_CONFIGURED' });
    return reply.send(config);
  }); 

  /** Create a deposit order: returns wallet address and amount to send (BEP-20 USDT on BSC). */
  app.post<{ Body: { amount: number } }>('/deposit/create', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const amount = Number(request.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return reply.status(400).send({ error: 'amount must be a positive number' });
    }
    try {
      const result = await createDeposit(user.sub, amount);
      return reply.send(result);
    } catch (e) {
      if (e instanceof DepositError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }
  });

  /** Submit tx hash to verify BSC transfer and credit balance. */
  app.post<{ Body: { tx_hash: string } }>('/deposit/verify', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const txHash = request.body?.tx_hash?.trim();
    if (!txHash) {
      return reply.status(400).send({ error: 'tx_hash is required' });
    }
    try {
      const result = await verifyDepositByTxHash(user.sub, txHash);
      return reply.send(result);
    } catch (e) {
      if (e instanceof DepositError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }
  });

  /** List current user's deposits (for UI). */
  app.get('/deposit/list', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const limit = Math.min(50, Math.max(1, Number((request.query as { limit?: string }).limit) || 20));
    const list = await listDeposits(user.sub, limit);
    return reply.send({ deposits: list });
  });
}
