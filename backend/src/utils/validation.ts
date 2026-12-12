import { Request, Response } from 'express';
import { z, ZodTypeAny } from 'zod';

// Shared field schemas. Limits are generous for real use but stop oversized or
// malformed payloads before they reach the database.
export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const hexSchema = (length: number) =>
  z.string().regex(new RegExp(`^[0-9a-f]{${length}}$`), `Expected ${length} hex characters`);
export const uuidSchema = z.string().uuid();

// AES-GCM payloads produced by the client: JSON string of { ciphertext, iv }
export const encryptedPayloadSchema = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .refine(value => {
      try {
        const parsed = JSON.parse(value);
        return typeof parsed?.ciphertext === 'string' && typeof parsed?.iv === 'string';
      } catch {
        return false;
      }
    }, 'Expected an encrypted payload');

export const base64Schema = (maxLength: number) =>
  z.string().max(maxLength).regex(/^[A-Za-z0-9+/=_-]+$/, 'Expected base64 data');

/**
 * Validates `data` against `schema`. On failure, sends a 400 and returns null,
 * so handlers can do: `const body = parse(res, schema, req.body); if (!body) return;`
 */
export function parse<S extends ZodTypeAny>(res: Response, schema: S, data: unknown): z.infer<S> | null {
  const result = schema.safeParse(data);
  if (!result.success) {
    res.status(400).json({
      error: 'Invalid request',
      details: result.error.issues.map(i => ({ field: i.path.join('.'), message: i.message })),
    });
    return null;
  }
  return result.data;
}

export const clientInfo = (req: Request) => ({
  userAgent: (req.headers['user-agent'] || 'Unknown Device').slice(0, 512),
  ip: req.ip || req.socket.remoteAddress || 'Unknown IP',
});

// Requests from the NexLock browser extension. They carry their own session:
// tokens travel in the response body and come back as `Authorization: Bearer`,
// never as cookies, so the extension and the web app never share (and rotate)
// the same refresh token.
//
// The custom header is also the CSRF defence for these requests: a web page
// cannot send it cross-origin, because the CORS preflight only allows
// FRONTEND_URL. The Origin check makes sure it came from an extension page.
export const EXTENSION_CLIENT_HEADER = 'x-nexlock-client';
export const isExtensionClient = (req: Request) =>
  req.headers[EXTENSION_CLIENT_HEADER] === 'extension' &&
  /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(String(req.headers.origin || ''));
