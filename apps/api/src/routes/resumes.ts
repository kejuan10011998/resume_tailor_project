import { FastifyInstance } from 'fastify';
import { prisma, Prisma, UserActionType } from 'database';
import { requireAuth, AuthenticatedRequest } from '../middleware/requireAuth.js';
import { isAdminEmail } from '../middleware/requireAdmin.js';
import { sanitizeUserPrompt } from '../lib/aiClient.js';
import { generateResumeDocx } from '../services/exportDocx.js';
import { logUserAction } from '../services/telemetry.js';
import { getResumeLimitForPlan, normalizePlan } from '../services/subscriptionPlans.js';
import { getPlanLockedResumeIds } from '../services/resumePlanSlots.js';

type ResumeDocumentJson = Prisma.InputJsonValue;
type TemplateSchemaJson = Prisma.InputJsonValue;

function tailorUserPromptFromCreateBody(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const v = (body as { tailorUserPrompt?: unknown }).tailorUserPrompt;
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return null;
  const s = sanitizeUserPrompt(v);
  return s.length ? s : null;
}

function tailorUserPromptFromPatchBody(
  body: Record<string, unknown>,
): 'omit' | string | null {
  if (!Object.prototype.hasOwnProperty.call(body, 'tailorUserPrompt')) return 'omit';
  const v = body.tailorUserPrompt;
  if (v === null) return null;
  if (typeof v !== 'string') return null;
  const s = sanitizeUserPrompt(v);
  return s.length ? s : null;
}

type ResumePromptDb = Pick<typeof prisma, 'resumePrompt'>;

/** Persists optional tailoring notes in `resume_prompts` (not on `resumes`). */
async function setResumeTailorPromptRow(
  resumeId: string,
  value: string | null,
  db: ResumePromptDb = prisma,
): Promise<void> {
  if (value === null) {
    await db.resumePrompt.deleteMany({ where: { resumeId } });
    return;
  }
  await db.resumePrompt.upsert({
    where: { resumeId },
    create: { resumeId, content: value },
    update: { content: value },
  });
}

export default async function resumesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/resumes', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const [resumes, userRow] = await Promise.all([
      prisma.resume.findMany({
        where: { userId: user.sub },
        orderBy: { createdAt: 'desc' },
        include: {
          template: {
            select: { id: true, name: true },
          },
        },
      }),
      prisma.user.findUnique({
        where: { id: user.sub },
        select: { subscriptionPlan: true },
      }),
    ]);

    const locked = await getPlanLockedResumeIds(user.sub, userRow?.subscriptionPlan, user.email);

    return reply.send({
      resumes: resumes.map((r: any) => ({
        id: r.id,
        createdAt: r.createdAt,
        templateId: r.templateId,
        name: r.name,
        templateName: r.template?.name ?? 'Template',
        jobLink: r.jobLink,
        planLocked: locked.has(r.id),
      })),
    });
  });

  app.post<{
    Body: { templateId: string; name?: string; tailorUserPrompt?: string | null };
  }>('/resumes', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const body = request.body ?? {};
    const { templateId, name: rawName } = body;
    if (!templateId) {
      return reply.status(400).send({ error: 'templateId is required' });
    }

    const template = await prisma.template.findFirst({
      where: {
        id: templateId,
        OR: [{ userId: null }, { userId: user!.sub }],
      },
    });
    if (!template) {
      return reply.status(404).send({ error: 'Template not found' });
    }

    const schema = (template.schema as TemplateSchemaJson | null) ?? {};
    const { document: _ignoredDoc, ...schemaWithoutDocument } = (schema as any) ?? {};
    const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : 'Untitled resume';

    const userRow = await prisma.user.findUnique({
      where: { id: user!.sub },
      select: { subscriptionPlan: true },
    });
    const isAdmin = isAdminEmail(user?.email);
    const normalizedPlan = normalizePlan(userRow?.subscriptionPlan);
    const resumeLimit = getResumeLimitForPlan(userRow?.subscriptionPlan);
    if (!isAdmin && resumeLimit != null) {
      const existingCount = await prisma.resume.count({ where: { userId: user!.sub } });
      if (existingCount >= resumeLimit) {
        return reply.status(402).send({
          error: `Your ${normalizedPlan} plan allows up to ${resumeLimit} resumes. Upgrade to continue.`,
          code: 'RESUME_PLAN_LIMIT_EXCEEDED',
          plan: normalizedPlan,
          resumeLimit,
          resumeUsed: existingCount,
        });
      }
    }

    const tailorUserPrompt = tailorUserPromptFromCreateBody(body);

    const resume = await prisma.$transaction(async (tx) => {
      const r = await tx.resume.create({
        data: {
          userId: user!.sub,
          templateId: template.id,
          templateSnapshot: schemaWithoutDocument as TemplateSchemaJson,
          name,
        },
      });
      if (tailorUserPrompt != null) {
        await setResumeTailorPromptRow(r.id, tailorUserPrompt, tx);
      }
      return r;
    });
    await logUserAction(user!.sub, UserActionType.RESUME_CREATED, 1, {
      resumeId: resume.id,
      templateId: template.id,
    });

    return reply.status(201).send({ id: resume.id });
  });

  app.get<{ Params: { id: string } }>('/resumes/:id', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;

    const [resume, userRow] = await Promise.all([
      prisma.resume.findFirst({
        where: { id, userId: user!.sub },
        include: {
          template: {
            select: { id: true, name: true, schema: true },
          },
          prompt: { select: { content: true } },
        },
      }),
      prisma.user.findUnique({
        where: { id: user!.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!resume) return reply.status(404).send({ error: 'Resume not found' });
    const locked = await getPlanLockedResumeIds(user!.sub, userRow?.subscriptionPlan, user?.email);
    if (locked.has(id)) {
      return reply.status(403).send({
        error: 'This resume is over your plan limit. Renew your subscription or delete extra resumes.',
        code: 'RESUME_PLAN_LOCKED',
      });
    }

    const schema: TemplateSchemaJson =
      (resume.templateSnapshot as TemplateSchemaJson | null) ??
      ((resume.template?.schema as TemplateSchemaJson | null) ?? {});

    const document: ResumeDocumentJson | null =
      (resume.document as ResumeDocumentJson | null) ?? null;

    return reply.send({
      id: resume.id,
      name: resume.name,
      templateId: resume.templateId,
      templateName: resume.template?.name ?? 'Template',
      schema,
      document,
      tailorUserPrompt: resume.prompt?.content ?? null,
      createdAt: resume.createdAt,
    });
  });

  app.post<{ Params: { id: string } }>('/resumes/:id/duplicate', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;

    const source = await prisma.resume.findFirst({
      where: { id, userId: user!.sub },
      include: { prompt: { select: { content: true } } },
    });
    if (!source) return reply.status(404).send({ error: 'Resume not found' });

    const userRow = await prisma.user.findUnique({
      where: { id: user!.sub },
      select: { subscriptionPlan: true },
    });
    const isAdmin = isAdminEmail(user?.email);
    const normalizedPlan = normalizePlan(userRow?.subscriptionPlan);
    const resumeLimit = getResumeLimitForPlan(userRow?.subscriptionPlan);
    const lockedIds = await getPlanLockedResumeIds(user!.sub, userRow?.subscriptionPlan, user?.email);
    if (!isAdmin && lockedIds.has(id)) {
      return reply.status(403).send({
        error: 'This resume is over your plan limit. Renew or delete extra resumes before duplicating.',
        code: 'RESUME_PLAN_LOCKED',
      });
    }
    if (!isAdmin && resumeLimit != null) {
      const existingCount = await prisma.resume.count({ where: { userId: user!.sub } });
      if (existingCount >= resumeLimit) {
        return reply.status(402).send({
          error: `Your ${normalizedPlan} plan allows up to ${resumeLimit} resumes. Upgrade to continue.`,
          code: 'RESUME_PLAN_LIMIT_EXCEEDED',
          plan: normalizedPlan,
          resumeLimit,
          resumeUsed: existingCount,
        });
      }
    }

    const copyName = `Copy of ${source.name?.trim() || 'Untitled resume'}`;

    const created = await prisma.$transaction(async (tx) => {
      const r = await tx.resume.create({
        data: {
          userId: user!.sub,
          templateId: source.templateId,
          templateSnapshot: source.templateSnapshot as TemplateSchemaJson,
          document: source.document as ResumeDocumentJson,
          name: copyName,
        },
      });
      const pc = source.prompt?.content;
      if (pc != null && pc.length > 0) {
        await setResumeTailorPromptRow(r.id, pc, tx);
      }
      return r;
    });
    await logUserAction(user!.sub, UserActionType.RESUME_DUPLICATED, 1, {
      sourceResumeId: source.id,
      resumeId: created.id,
    });

    return reply.status(201).send({ id: created.id, name: created.name });
  });

  app.patch<{
    Params: { id: string };
    Body: {
      name?: string;
      document?: ResumeDocumentJson;
      schema?: TemplateSchemaJson;
      tailorUserPrompt?: string | null;
    };
  }>('/resumes/:id', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = body.name as string | undefined;
    const document = body.document as ResumeDocumentJson | undefined;
    const schema = body.schema as TemplateSchemaJson | undefined;

    const [existing, userRow] = await Promise.all([
      prisma.resume.findFirst({
        where: { id, userId: user!.sub },
      }),
      prisma.user.findUnique({
        where: { id: user!.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!existing) return reply.status(404).send({ error: 'Resume not found' });
    const locked = await getPlanLockedResumeIds(user!.sub, userRow?.subscriptionPlan, user?.email);
    if (locked.has(id)) {
      return reply.status(403).send({
        error: 'This resume is over your plan limit. Renew your subscription or delete extra resumes.',
        code: 'RESUME_PLAN_LOCKED',
      });
    }

    const promptPatch = tailorUserPromptFromPatchBody(body);

    const resumeData = {
      ...(name !== undefined && { name: name?.trim() || null }),
      ...(document !== undefined && { document: document as ResumeDocumentJson }),
      ...(schema !== undefined && {
        templateSnapshot: (() => {
          const base = (schema as any) ?? {};
          const { document: _doc, ...rest } = base;
          return rest as TemplateSchemaJson;
        })(),
      }),
    };

    if (Object.keys(resumeData).length === 0 && promptPatch === 'omit') {
      return reply.send({ id });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u =
        Object.keys(resumeData).length > 0
          ? await tx.resume.update({
              where: { id },
              data: resumeData,
            })
          : await tx.resume.findUniqueOrThrow({ where: { id } });
      if (promptPatch !== 'omit') {
        await setResumeTailorPromptRow(id, promptPatch, tx);
      }
      return u;
    });
    await logUserAction(user!.sub, UserActionType.RESUME_UPDATED, 1, {
      resumeId: updated.id,
    });

    return reply.send({ id: updated.id });
  });

  app.delete<{ Params: { id: string } }>('/resumes/:id', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;
    const existing = await prisma.resume.findFirst({
      where: { id, userId: user!.sub },
    });
    if (!existing) return reply.status(404).send({ error: 'Resume not found' });
    await prisma.resume.delete({ where: { id } });
    await logUserAction(user!.sub, UserActionType.RESUME_DELETED, 1, {
      resumeId: id,
    });
    return reply.status(204).send();
  });

  app.post<{ Params: { id: string } }>(
    '/templates/from-resume/:id',
    async (request, reply) => {
      const { user } = request as AuthenticatedRequest;
      const { id } = request.params;

      const [resume, userRow] = await Promise.all([
        prisma.resume.findFirst({
          where: { id, userId: user!.sub },
          include: {
            template: { select: { name: true } },
          },
        }),
        prisma.user.findUnique({
          where: { id: user!.sub },
          select: { subscriptionPlan: true },
        }),
      ]);
      if (!resume) return reply.status(404).send({ error: 'Resume not found' });
      const locked = await getPlanLockedResumeIds(user!.sub, userRow?.subscriptionPlan, user?.email);
      if (locked.has(id)) {
        return reply.status(403).send({
          error: 'This resume is over your plan limit. Renew your subscription or delete extra resumes.',
          code: 'RESUME_PLAN_LOCKED',
        });
      }

      const schema =
        (resume.templateSnapshot as TemplateSchemaJson | null) ?? undefined;
      if (!schema) {
        return reply.status(400).send({ error: 'No template snapshot to save' });
      }

      const baseName = resume.template?.name ?? 'My template';
      const candidateName = `${baseName} (custom)`;

      const created = await prisma.template.create({
        data: {
          userId: user!.sub,
          name: candidateName,
          schema,
        },
      });

      return reply.status(201).send({
        id: created.id,
        name: created.name,
      });
    }
  );

  app.get<{ Params: { id: string } }>('/resumes/:id/pdf', async (_request, reply) => {
    return reply.status(410).send({
      error:
        'Server-side PDF export is disabled. Open the resume in the editor and download PDF in the browser.',
    });
  });

  app.get<{ Params: { id: string } }>('/resumes/:id/docx', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    const { id } = request.params;

    const [resume, userRow] = await Promise.all([
      prisma.resume.findFirst({
        where: { id, userId: user!.sub },
        include: {
          template: { select: { name: true } },
        },
      }),
      prisma.user.findUnique({
        where: { id: user!.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!resume) return reply.status(404).send({ error: 'Resume not found' });
    const locked = await getPlanLockedResumeIds(user!.sub, userRow?.subscriptionPlan, user?.email);
    if (locked.has(id)) {
      return reply.status(403).send({
        error: 'This resume is over your plan limit. Renew your subscription or delete extra resumes.',
        code: 'RESUME_PLAN_LOCKED',
      });
    }

    const bytes = await generateResumeDocx(resume);

    reply
      .header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
      .header('Content-Disposition', `attachment; filename="resume-${resume.id}.docx"`)
      .send(Buffer.from(bytes));
  });
}

