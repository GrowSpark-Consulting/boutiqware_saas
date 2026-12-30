import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createDb, createPool, users, sessions, accounts, verifications } from '@bw/db';
import { env, isProd } from '../env';
import { sendMail } from './mailer';

const authDb = createDb(createPool(env.databaseUrl, 5));

/**
 * Better Auth: email + password, verification, reset, optional Google. Sessions live in Postgres
 * and travel in an HTTP-only cookie. The browser talks to it through the web app's /api proxy,
 * so cookies are first-party.
 */
export const auth = betterAuth({
  baseURL: env.authUrl,
  basePath: '/api/auth',
  secret: env.authSecret,
  trustedOrigins: [env.webUrl, env.authUrl],
  database: drizzleAdapter(authDb, {
    provider: 'pg',
    usePlural: true,
    schema: { users, sessions, accounts, verifications },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    // Verification is enforced only when email delivery is configured.
    requireEmailVerification: !!env.smtpUrl,
    sendResetPassword: async ({ user, url }) => {
      await sendMail(user.email, 'Reset your BoutiqueWare password', `Reset your password: ${url}`);
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail(user.email, 'Verify your email for BoutiqueWare', `Verify your email: ${url}`);
    },
  },
  socialProviders:
    env.googleClientId && env.googleClientSecret
      ? { google: { clientId: env.googleClientId, clientSecret: env.googleClientSecret } }
      : {},
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 60 * 5 },
  },
  advanced: {
    useSecureCookies: isProd,
  },
});

export type AuthSession = Awaited<ReturnType<typeof auth.api.getSession>>;
