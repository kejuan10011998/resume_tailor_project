import 'next-auth';

declare module 'next-auth' {
  interface User {
    id?: string;
    token?: string;
    subscriptionPlan?: string;
  }

  interface Session {
    accessToken?: string;
    subscriptionPlan?: string;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
    accessToken?: string;
    subscriptionPlan?: string;
  }
}
