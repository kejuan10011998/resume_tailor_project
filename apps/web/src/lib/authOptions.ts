import type { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';

// Prefer IPv4 loopback on Windows to avoid some ::1 EACCES issues.
const API_URL =
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://127.0.0.1:4000';

function parseAdminEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

const adminEmails = parseAdminEmails(process.env.ADMIN_EMAILS);

function checkIsAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmails.has(email.trim().toLowerCase());
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        try {
          if (!credentials?.email || !credentials?.password) return null;
          const url = `${API_URL}/api/auth/login`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: credentials.email,
              password: credentials.password,
            }),
          });

          const data = (await res.json().catch(() => null)) as
            | {
                user?: { id: string; email: string; name?: string | null; subscriptionPlan?: string };
                token?: string;
                code?: string;
              }
            | null;

          if (!res.ok) {
            const bodyPreview =
              data && typeof data === 'object' && 'error' in data
                ? String((data as { error?: string }).error)
                : '';
            console.warn('[NextAuth] Credentials login failed', {
              url,
              status: res.status,
              body: bodyPreview?.slice?.(0, 500) ?? bodyPreview,
            });
            return null;
          }

          if (!data?.user || !data?.token) {
            return null;
          }
          return {
            id: data.user!.id,
            email: data.user!.email,
            name: data.user!.name ?? undefined,
            image: null,
            token: data.token,
            subscriptionPlan: data.user!.subscriptionPlan,
          };
        } catch (err) {
          console.error('[NextAuth] Credentials authorize error', err);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.accessToken = (user as { token?: string }).token;
        token.subscriptionPlan = (user as { subscriptionPlan?: string })
          .subscriptionPlan;
        token.isAdmin = checkIsAdmin(user.email);
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.id as string;
        (session as { accessToken?: string }).accessToken =
          token.accessToken as string;
        (session as { subscriptionPlan?: string }).subscriptionPlan =
          token.subscriptionPlan as string;
        (session as { isAdmin?: boolean }).isAdmin = Boolean(token.isAdmin);
      }
      return session;
    },
  },
  session: { strategy: 'jwt', maxAge: 7 * 24 * 60 * 60 },
  pages: { signIn: '/login' },
  secret: process.env.NEXTAUTH_SECRET,
};

