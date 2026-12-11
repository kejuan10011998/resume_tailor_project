import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { prisma } from 'database';
import { signToken } from '../lib/auth.js';
import { sendMail } from '../services/email.js';
import { shouldVerifyEmail } from '../lib/emailVerificationPolicy.js';
import { grantSignupBonusForNewUser } from '../services/billing.js';

const SALT_ROUNDS = 10;
const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_EXPIRY_MS = 60 * 60 * 1000; // 1 hour
const VERIFY_TOKEN_BYTES = 32;
const VERIFY_TOKEN_EXPIRY_MS = 48 * 60 * 60 * 1000; // 48 hours

const REFERRAL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const REFERRAL_CODE_LENGTH = 8;

function normalizeReferrerCodeInput(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!s || s.length > 32) return null;
  return s;
}

async function allocateUniqueReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = '';
    for (let i = 0; i < REFERRAL_CODE_LENGTH; i++) {
      code += REFERRAL_CODE_ALPHABET[crypto.randomInt(0, REFERRAL_CODE_ALPHABET.length)];
    }
    const taken = await prisma.user.findUnique({
      where: { referralCode: code },
      select: { id: true },
    });
    if (!taken) return code;
  }
  throw new Error('Failed to allocate referral code');
}

function frontendBaseUrl(): string {
  return (
    (process.env.FRONTEND_URL || process.env.NEXT_PUBLIC_API_URL || '').replace(/\/api\/?$/, '') ||
    'http://localhost:3000'
  );
}

function passwordResetEmailSubject(): string {
  const custom = process.env.PASSWORD_RESET_EMAIL_SUBJECT?.trim();
  if (custom) return custom;
  return 'Reset your password – AICraftRP';
}

function verifyEmailSubject(): string {
  const custom = process.env.VERIFY_EMAIL_SUBJECT?.trim();
  if (custom) return custom;
  return 'Verify your email – AICraftRP';
}

export default async function authRoutes(app: FastifyInstance) {
  app.post<{
    Body: { email: string; password: string; name?: string; referrerCode?: string };
  }>('/auth/register', async (request, reply) => {
    const { email, password, name, referrerCode: referrerCodeRaw } = request.body ?? {};
    if (!email?.trim() || !password) {
      return reply.status(400).send({ error: 'Email and password are required' });
    }
    const emailNorm = email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: emailNorm } });
    if (existing) {
      return reply.status(409).send({ error: 'Email already registered' });
    }

    let referredByUserId: string | undefined;
    const normalizedRef = normalizeReferrerCodeInput(referrerCodeRaw);
    if (normalizedRef) {
      const referrer = await prisma.user.findUnique({
        where: { referralCode: normalizedRef },
        select: { id: true, email: true },
      });
      if (!referrer) {
        return reply.status(400).send({ error: 'Invalid referral code' });
      }
      if (referrer.email === emailNorm) {
        return reply.status(400).send({ error: 'You cannot use your own referral code' });
      }
      referredByUserId = referrer.id;
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const verify = shouldVerifyEmail();
    const verifyToken = verify ? crypto.randomBytes(VERIFY_TOKEN_BYTES).toString('hex') : null;
    const verifyExpires = verify ? new Date(Date.now() + VERIFY_TOKEN_EXPIRY_MS) : null;

    const referralCode = await allocateUniqueReferralCode();

    const user = await prisma.user.create({
      data: {
        email: emailNorm,
        name: name?.trim() || null,
        passwordHash,
        emailVerifiedAt: verify ? null : new Date(),
        emailVerifyToken: verifyToken,
        emailVerifyExpires: verifyExpires,
        referralCode,
        referredByUserId: referredByUserId ?? null,
      },
    });

    try {
      await grantSignupBonusForNewUser(user.id);
    } catch (bonusErr) {
      console.error('[auth] grant signup bonus failed', bonusErr);
    }

    if (verify && verifyToken) {
      const verifyLink = `${frontendBaseUrl()}/verify-email?token=${verifyToken}`;
      const sent = await sendMail({
        to: user.email,
        subject: verifyEmailSubject(),
        text: `Welcome to AICraftRP. Verify your email to activate your account (link valid for 48 hours):\n\n${verifyLink}\n\nIf you didn't create an account, you can ignore this email.`,
        html: `<p>Welcome to AICraftRP. Click below to verify your email and activate your account (link valid for 48 hours):</p><p><a href="${verifyLink}">${verifyLink}</a></p><p>If you didn't create an account, you can ignore this email.</p>`,
      });
      if (!sent) {
        console.warn('[auth] Verification email not sent (email not configured or provider error). User can use resend after configuring mail.');
      }
      return reply.status(201).send({
        ok: true,
        needsEmailVerification: true,
        email: user.email,
        message:
          'Account created. Check your email for a verification link before signing in.',
        ...(process.env.NODE_ENV !== 'production' ? { devVerifyLink: verifyLink } : {}),
      });
    }

    const token = signToken({ sub: user.id, email: user.email });
    return reply.send({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        subscriptionPlan: user.subscriptionPlan,
        referralCode: user.referralCode,
      },
      token,
    });
  });

  app.post<{
    Body: { email: string; password: string };
  }>('/auth/login', async (request, reply) => {
    const { email, password } = request.body ?? {};
    if (!email?.trim() || !password) {
      return reply.status(400).send({ error: 'Email and password are required' });
    }
    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return reply.status(401).send({ error: 'Invalid email or password' });
    }
    if (user.bannedAt) {
      return reply.status(403).send({ error: 'Account is banned. Contact support.', code: 'ACCOUNT_BANNED' });
    }
    if (shouldVerifyEmail() && !user.emailVerifiedAt) {
      return reply.status(403).send({
        error:
          'Please verify your email before signing in. Check your inbox or use “Resend verification” on the login page.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }
    const token = signToken({ sub: user.id, email: user.email });
    return reply.send({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        subscriptionPlan: user.subscriptionPlan,
        referralCode: user.referralCode,
        importantClient: Boolean(user.importantClient),
      },
      token,
    });
  });

  /** Forgot password: create reset token, store with expiry, and send reset link to user's email if SMTP is configured. */
  app.post<{
    Body: { email: string };
  }>('/auth/forgot-password', async (request, reply) => {
    const email = (request.body as { email?: string })?.email?.trim()?.toLowerCase();
    if (!email) {
      return reply.status(400).send({ error: 'Email is required' });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    // Always return success to avoid leaking whether the email exists
    const resetToken = crypto.randomBytes(RESET_TOKEN_BYTES).toString('hex');
    const expiresAt = new Date(Date.now() + RESET_TOKEN_EXPIRY_MS);
    const resetLink = `${frontendBaseUrl()}/reset-password?token=${resetToken}`;

    if (user) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetPasswordToken: resetToken,
          resetPasswordExpires: expiresAt,
        },
      });
      const sent = await sendMail({
        to: user.email,
        subject: passwordResetEmailSubject(),
        text: `You requested a password reset. Open this link to set a new password (valid for 1 hour):\n\n${resetLink}\n\nIf you didn't request this, you can ignore this email.`,
        html: `<p>You requested a password reset. Click the link below to set a new password (valid for 1 hour):</p><p><a href="${resetLink}">${resetLink}</a></p><p>If you didn't request this, you can ignore this email.</p>`,
      });
      if (!sent) {
        console.warn('[auth] Forgot password: SMTP not configured or send failed; user exists but did not receive email.');
      }
    }

    return reply.send({
      ok: true,
      message: 'If an account exists for that email, you will receive instructions to reset your password.',
      ...(process.env.NODE_ENV !== 'production' ? { resetLink } : {}),
    });
  });

  /** Reset password: validate token and set new password. */
  app.post<{
    Body: { token: string; newPassword: string };
  }>('/auth/reset-password', async (request, reply) => {
    const { token, newPassword } = (request.body as { token?: string; newPassword?: string }) ?? {};
    if (!token?.trim() || !newPassword || newPassword.length < 6) {
      return reply.status(400).send({
        error: 'Valid token and new password (at least 6 characters) are required',
      });
    }
    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: token.trim(),
        resetPasswordExpires: { gt: new Date() },
      },
    });
    if (!user) {
      return reply.status(400).send({
        error: 'Invalid or expired reset link. Request a new one from the forgot password page.',
      });
    }
    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
    });
    return reply.send({
      ok: true,
      message: 'Password has been reset. You can sign in with your new password.',
    });
  });

  /** Confirm email address using the token from the verification email. */
  app.post<{
    Body: { token: string };
  }>('/auth/verify-email', async (request, reply) => {
    const token = (request.body as { token?: string })?.token?.trim();
    if (!token) {
      return reply.status(400).send({ error: 'Verification token is required' });
    }
    const row = await prisma.user.findFirst({
      where: {
        emailVerifyToken: token,
        emailVerifyExpires: { gt: new Date() },
      },
    });
    if (!row) {
      return reply.status(400).send({
        error: 'Invalid or expired verification link. Request a new one from the login page.',
      });
    }
    await prisma.user.update({
      where: { id: row.id },
      data: {
        emailVerifiedAt: new Date(),
        emailVerifyToken: null,
        emailVerifyExpires: null,
      },
    });
    return reply.send({
      ok: true,
      message: 'Your email is verified. You can sign in now.',
    });
  });

  /** Resend verification email (no account enumeration). */
  app.post<{
    Body: { email: string };
  }>('/auth/resend-verification', async (request, reply) => {
    const email = (request.body as { email?: string })?.email?.trim()?.toLowerCase();
    if (!email) {
      return reply.status(400).send({ error: 'Email is required' });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    let devVerifyLink: string | undefined;
    if (user && shouldVerifyEmail() && !user.emailVerifiedAt) {
      const verifyToken = crypto.randomBytes(VERIFY_TOKEN_BYTES).toString('hex');
      const verifyExpires = new Date(Date.now() + VERIFY_TOKEN_EXPIRY_MS);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerifyToken: verifyToken,
          emailVerifyExpires: verifyExpires,
        },
      });
      const verifyLink = `${frontendBaseUrl()}/verify-email?token=${verifyToken}`;
      if (process.env.NODE_ENV !== 'production') {
        devVerifyLink = verifyLink;
      }
      const sent = await sendMail({
        to: user.email,
        subject: verifyEmailSubject(),
        text: `Verify your AICraftRP account (link valid for 48 hours):\n\n${verifyLink}\n\nIf you didn't request this, you can ignore this email.`,
        html: `<p>Click below to verify your email (link valid for 48 hours):</p><p><a href="${verifyLink}">${verifyLink}</a></p><p>If you didn't request this, you can ignore this email.</p>`,
      });
      if (!sent) {
        console.warn('[auth] Resend verification: email send failed', { email: user.email });
      }
    }
    return reply.send({
      ok: true,
      message: 'If an account exists and still needs verification, we sent a new link to that address.',
      ...(devVerifyLink ? { devVerifyLink } : {}),
    });
  });
}
