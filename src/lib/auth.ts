import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { adminAc, userAc } from "better-auth/plugins/admin/access";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { eq, sql } from "drizzle-orm";
import { db } from "../db"; // Your optimized Drizzle instance
import { user as userTable } from "../db/schema";
import { passwordResetEmailHtml, sendEmail, verificationEmailHtml } from "../server/email";
import { trustedOrigins } from "./trusted-origins";
import { googleEmailVerified } from "../server/google-verification";
import { createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { authActivity } from "../server/auth-activity";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
  }),
  trustedOrigins,
  session: {
    // Every authMiddleware call (nearly every admin server function, plus the
    // 15-30s dashboard polling) used to hit the session table. With the cookie
    // cache, better-auth verifies a short-lived signed session cookie instead
    // and only re-reads the DB once it expires. Trade-off: a ban, role change
    // or session revocation can take up to maxAge to take effect.
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },
  user: {
    fields: {
      role: "role",
    },
    additionalFields: {
      phone: {
        type: "string",
        required: false,
        input: true,
      },
      organization: {
        type: "string",
        required: false,
        input: true,
      },
      jobTitle: {
        type: "string",
        required: false,
        input: true,
      },
      address: {
        type: "string",
        required: false,
        input: true,
      },
    },
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
      // Google's signed email_verified claim proves the user owns the address,
      // so a Google sign-up starts verified, and an existing unverified
      // account becomes verified at its next Google sign-in (better-auth
      // upgrades it when the claim is true). Exception: accounts a super
      // admin deliberately marked unverified (email_verification_revoked) --
      // for those the claim is ignored, so the admin's decision sticks until
      // the user verifies through an emailed link.
      mapProfileToUser: async (profile: any) => ({
        emailVerified: await googleEmailVerified(profile, async (email) => {
          const [existing] = await db
            .select({ revoked: userTable.emailVerificationRevoked })
            .from(userTable)
            .where(eq(sql`lower(${userTable.email})`, email));
          return existing?.revoked;
        }),
      }),
    },
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    // "Forgot password?" flow (/auth/forgot-password -> email -> /auth/reset-password).
    // Tokens are single-use and expire after 1 hour; better-auth answers the
    // request identically whether or not the email exists (no account enumeration).
    sendResetPassword: async ({ user, url }: any) => {
      try {
        await sendEmail({
          to: user.email,
          subject: "Reset your Heravote password",
          html: passwordResetEmailHtml({ name: user.name, url }),
        });
      } catch (err) {
        console.error('[AUTH] failed to send password reset email:', err);
      }
    },
    resetPasswordTokenExpiresIn: 60 * 60,
    // A reset (by the user or via a super admin's reset link) signs the account
    // out everywhere, in case the old password was compromised.
    revokeSessionsOnPasswordReset: true,
    // Unverified users are allowed to sign in -- verification instead gates
    // specific actions (see createElectionFn/createEventFn) rather than login
    // itself, since role=super accounts must never be blocked by it.
  },

  // Sends a verification link on signup and whenever a caller explicitly
  emailVerification: {
    sendVerificationEmail: async ({ user, url }: any) => {
      // sendEmail now throws on failure -- caught here so a broken mail
      // provider can't turn into a failed signup/verification request.
      try {
        await sendEmail({
          to: user.email,
          subject: "Verify your Heravote account",
          html: verificationEmailHtml({ name: user.name, url }),
        });
      } catch (err) {
        console.error('[AUTH] failed to send verification email:', err);
      }
    },
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
  },
  advanced: {
    // nginx sets X-Real-IP to the visitor's address (restored from Cloudflare
    // by real_ip, see /etc/nginx/snippets/cloudflare.conf) and overwrites any
    // client-sent value; Node's port is firewalled to loopback. The default,
    // X-Forwarded-For, arrives as a two-entry chain that Better Auth refuses
    // to trust, which put every visitor in ONE shared sign-in rate-limit
    // bucket ("Rate limiting could not determine a client IP").
    ipAddress: {
      ipAddressHeaders: ["x-real-ip"],
    },
    cookieOptions: {
      // "lax" (was "none"): admin pages and the API share one site (including
      // *.heravote.com subdomains, which count as same-site), and the Google
      // OAuth callback is a top-level GET navigation that lax still allows.
      // "none" let any third-party site send credentialed requests (CSRF).
      sameSite: "lax",
      secure: true,
    },
    crossSubDomainCookies: {
      enabled: true,
      ... process.env.NODE_ENV == 'production' && ({ domain: ".heravote.com" }),
    },
  },
  // Activity log: sign-ins, sign-outs, password and profile changes, and what
  // super admins do to accounts. See src/server/auth-activity.ts.
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // The session is gone once sign-out has run, so note who it was first.
      if (ctx.path === "/sign-out" && ctx.request) {
        const current = await getSessionFromCtx(ctx).catch(() => null);
        if (current) await authActivity.signedOut(current, ctx.request.headers);
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      // Only real HTTP calls: auth.api calls made inside a server function
      // are logged by that function (see authMiddleware).
      if (!ctx.request || !authActivity.logsPath(ctx.path)) return;
      const returned = ctx.context.returned;
      const failed = isAPIError(returned) || returned instanceof Error;
      const current = ctx.context.session ?? (failed ? null : await getSessionFromCtx(ctx).catch(() => null));
      await authActivity.afterEndpoint({ path: ctx.path, body: ctx.body, failed, session: current, headers: ctx.request.headers });
    }),
  },
  databaseHooks: {
    session: {
      create: {
        after: async (session: any, ctx: any) => {
          await authActivity.sessionCreated(session, ctx?.path);
        },
      },
    },
    account: {
      update: {
        after: async (acc: any, ctx: any) => {
          if (ctx?.path === "/reset-password") await authActivity.passwordReset(acc.userId, ctx?.request?.headers);
        },
      },
    },
    user: {
      create: {
        after: async (created: any, ctx: any) => {
          await authActivity.userCreated(created, ctx?.path, ctx?.context?.session, ctx?.request?.headers);
        },
      },
      delete: {
        after: async (deleted: any, ctx: any) => {
          await authActivity.userDeleted(deleted, ctx?.context?.session, ctx?.request?.headers);
        },
      },
      update: {
        // Clicking an emailed verification link proves ownership again, so it
        // lifts a super admin's "unverified" mark (see mapProfileToUser above).
        after: async (updated: any, ctx: any) => {
          if (updated?.emailVerified && ctx?.path === "/verify-email") {
            await db
              .update(userTable)
              .set({ emailVerificationRevoked: false })
              .where(eq(userTable.id, updated.id));
            await authActivity.emailVerified(updated, ctx?.request?.headers);
          }
        },
      },
    },
  },
  plugins: [
    admin({
      defaultRole: "user",
      adminRoles: ["super"],
      roles: {
        super: adminAc,
        user: userAc,
      },
    }),
    tanstackStartCookies()
  ]
} as any);
