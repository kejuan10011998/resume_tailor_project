/**
 * Email sender for transactional emails (password reset, confirm email).
 * Prefer Resend API on Railway (no SMTP ports blocked). Fallback: SMTP (localhost, etc.).
 *
 * Resend (works on Railway): set RESEND_API_KEY and MAIL_FROM (e.g. "Name <noreply@aicraftrp.com>" after verifying the domain in Resend).
 * SMTP: set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.
 */

export type SendMailOptions = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

const RESEND_API_URL = 'https://api.resend.com/emails';

function getFromAddress(): string {
  const from = process.env.MAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || 'noreply@localhost';
  if (from.includes('@')) return from;
  return `${from} <${process.env.SMTP_USER || 'noreply@localhost'}>`;
}

function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

async function sendViaResend(options: SendMailOptions): Promise<boolean> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return false;
  try {
    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        from: getFromAddress(),
        to: [options.to],
        subject: options.subject,
        text: options.text,
        html: options.html ?? options.text.replace(/\n/g, '<br>\n'),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn('[email] Resend API failed', { status: res.status, to: options.to, data });
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[email] Resend send failed', { to: options.to, subject: options.subject, err });
    return false;
  }
}

let transporter: import('nodemailer').Transporter | null = null;

function isSmtpConfigured(): boolean {
  const host = process.env.SMTP_HOST?.trim();
  const port = process.env.SMTP_PORT?.trim();
  return Boolean(host && port);
}

async function getTransporter(): Promise<import('nodemailer').Transporter | null> {
  if (transporter) return transporter;
  if (!isSmtpConfigured()) return null;
  const nodemailer = await import('nodemailer');
  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  transporter = nodemailer.default.createTransport({
    host,
    port,
    secure,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 60000,
    greetingTimeout: 30000,
    socketTimeout: 60000,
  });
  return transporter;
}

async function sendViaSmtp(options: SendMailOptions): Promise<boolean> {
  const transport = await getTransporter();
  if (!transport) return false;
  try {
    await transport.sendMail({
      from: getFromAddress(),
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html ?? options.text.replace(/\n/g, '<br>\n'),
    });
    return true;
  } catch (err) {
    const host = process.env.SMTP_HOST?.trim();
    const port = process.env.SMTP_PORT?.trim();
    console.warn('[email] SMTP send failed', {
      to: options.to,
      subject: options.subject,
      smtp: host && port ? `${host}:${port}` : '(not set)',
      err: err instanceof Error ? { message: err.message, code: (err as NodeJS.ErrnoException).code } : err,
    });
    return false;
  }
}

/**
 * Send an email. Uses Resend API if RESEND_API_KEY is set (recommended on Railway), otherwise SMTP.
 * Returns true if sent, false if not configured or send failed.
 */
export async function sendMail(options: SendMailOptions): Promise<boolean> {
  if (isResendConfigured()) {
    const ok = await sendViaResend(options);
    if (ok) return true;
  }
  if (isSmtpConfigured()) {
    return sendViaSmtp(options);
  }
  return false;
}

export function isEmailConfigured(): boolean {
  return isResendConfigured() || isSmtpConfigured();
}
