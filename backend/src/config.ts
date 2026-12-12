// Load .env before anything reads process.env. This module must be the first
// import in server.ts: ES imports are evaluated before the importing module's
// body, so calling dotenv.config() inside server.ts is too late for modules that
// read process.env at load time.
import 'dotenv/config';
import { z } from 'zod';

const secret = (name: string) =>
  z
    .string({ required_error: `${name} is required` })
    .min(32, `${name} must be at least 32 characters (generate one with: openssl rand -base64 48)`);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(5001),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    FRONTEND_URL: z.string().url('FRONTEND_URL must be a valid URL'),
    JWT_SECRET: secret('JWT_SECRET'),
    REFRESH_JWT_SECRET: secret('REFRESH_JWT_SECRET'),
    COOKIE_SECRET: secret('COOKIE_SECRET'),
    WEBAUTHN_RP_ID: z.string().min(1).optional(),
    // Number of reverse proxies in front of the API (for correct req.ip / rate limiting)
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    // Blockchain integrity anchoring (optional: set all three or none)
    ANCHOR_RPC_URL: z.string().url().optional(),
    ANCHOR_CONTRACT_ADDRESS: z
      .string()
      .regex(/^0x[0-9a-fA-F]{40}$/, 'ANCHOR_CONTRACT_ADDRESS must be a 0x-prefixed address')
      .optional(),
    ANCHOR_PRIVATE_KEY: z
      .string()
      .regex(/^0x[0-9a-fA-F]{64}$/, 'ANCHOR_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key')
      .optional(),
    // Anchor RPC the browser uses (same value as the frontend build's VITE_ANCHOR_RPC_URL)
    VITE_ANCHOR_RPC_URL: z.string().url().optional(),
    // Folder with the built web app (frontend/dist) to serve from this server
    FRONTEND_DIST: z.string().min(1).optional(),
    ANCHOR_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(24 * 60).default(10),
  })
  .refine(
    env =>
      [env.ANCHOR_RPC_URL, env.ANCHOR_CONTRACT_ADDRESS, env.ANCHOR_PRIVATE_KEY].every(Boolean) ||
      [env.ANCHOR_RPC_URL, env.ANCHOR_CONTRACT_ADDRESS, env.ANCHOR_PRIVATE_KEY].every(v => !v),
    { message: 'Set all of ANCHOR_RPC_URL, ANCHOR_CONTRACT_ADDRESS and ANCHOR_PRIVATE_KEY, or none of them' }
  )
  .refine(env => env.JWT_SECRET !== env.REFRESH_JWT_SECRET, {
    message: 'JWT_SECRET and REFRESH_JWT_SECRET must be different',
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Fail fast: running with missing or weak secrets would let anyone forge tokens.
  console.error('Invalid server configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.') || 'env'}: ${issue.message}`);
  }
  process.exit(1);
}

const env = parsed.data;

export const config = {
  nodeEnv: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  port: env.PORT,
  frontendUrl: env.FRONTEND_URL,
  jwtSecret: env.JWT_SECRET,
  refreshJwtSecret: env.REFRESH_JWT_SECRET,
  cookieSecret: env.COOKIE_SECRET,
  webauthnRpId: env.WEBAUTHN_RP_ID || new URL(env.FRONTEND_URL).hostname,
  trustProxy: env.TRUST_PROXY,
  frontendDist: env.FRONTEND_DIST ?? null,
  // Other origins the served web app may call: the anchor RPC it reads in the browser
  cspConnectExtra: env.VITE_ANCHOR_RPC_URL ? [new URL(env.VITE_ANCHOR_RPC_URL).origin] : [],
  anchor: env.ANCHOR_RPC_URL
    ? {
        rpcUrl: env.ANCHOR_RPC_URL,
        contractAddress: env.ANCHOR_CONTRACT_ADDRESS!,
        privateKey: env.ANCHOR_PRIVATE_KEY!,
        intervalMinutes: env.ANCHOR_INTERVAL_MINUTES,
      }
    : null,
} as const;
