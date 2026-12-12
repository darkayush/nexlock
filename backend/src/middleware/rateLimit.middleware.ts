import rateLimit from 'express-rate-limit';

const limiter = (windowMinutes: number, max: number, message: string) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
  });

// Login, register and biometric login: credential guessing targets
export const authRateLimiter = limiter(
  15,
  15,
  'Too many authentication attempts from this IP. Please try again after 15 minutes.'
);

// Endpoints that verify a password or 2FA code for an existing session
export const sensitiveActionRateLimiter = limiter(
  15,
  10,
  'Too many verification attempts. Please try again after 15 minutes.'
);

// Salt lookups and token refresh: cheap per call, but abusable for enumeration or load
export const lookupRateLimiter = limiter(15, 100, 'Too many requests. Please slow down.');

// Default for every other authenticated API call
export const apiRateLimiter = limiter(1, 300, 'Too many requests. Please slow down.');
