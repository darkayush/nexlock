// Must stay the first import: loads and validates .env before any other module reads it
import { config } from './config.js';
import express from 'express';
import compression from 'compression';
import cors from 'cors';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.routes.js';
import vaultRoutes from './routes/vault.routes.js';
import enterpriseRoutes from './routes/enterprise.routes.js';
import approvalRoutes from './routes/approval.routes.js';
import filesRoutes from './routes/files.routes.js';
import integrityRoutes from './integrity/integrity.routes.js';
import { startAnchorScheduler } from './integrity/anchor.service.js';
import { isExtensionClient } from './utils/validation.js';

const app = express();
const PORT = config.port;
const FRONTEND_URL = config.frontendUrl;

app.disable('x-powered-by');
// Only trust X-Forwarded-For from the configured number of proxies, so clients
// cannot spoof their IP to dodge rate limits
app.set('trust proxy', config.trustProxy);

// The built web app, when this server also serves it (one-service deploys such
// as Railway). Unset or missing folder: API only, the frontend is hosted elsewhere.
const FRONTEND_DIST = config.frontendDist ? path.resolve(config.frontendDist) : null;
const serveFrontend = !!FRONTEND_DIST && existsSync(path.join(FRONTEND_DIST, 'index.html'));

// 1. Security Headers with Helmet
// This policy also covers the web app when it is served from here, so it must
// match the app's own policy (frontend/vite.config.ts):
// - 'wasm-unsafe-eval': Argon2id runs as WebAssembly in the browser
// - the anchor RPC: the browser reads the anchor contract directly
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'], // blob: for previews of decrypted images
        fontSrc: ["'self'"],
        connectSrc: ["'self'", FRONTEND_URL, ...config.cspConnectExtra],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProduction ? [] : null,
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  })
);

// 2. CORS configuration (allowing credentials for cookies)
app.use(
  cors({
    origin: FRONTEND_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-NexLock-Client'],
  })
);

// 3. Parsers
// gzip responses: the app's JavaScript shrinks to about a third
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser(config.cookieSecret));

// 4. Custom CSRF Protection via Origin Verification
// For mutative requests, verify that the Origin header matches FRONTEND_URL
app.use((req, res, next) => {
  const method = req.method;
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];

  // The browser extension authenticates with its own header and bearer token,
  // not cookies (see isExtensionClient), so the web-app Origin rule does not apply
  if (!safeMethods.includes(method) && !isExtensionClient(req)) {
    const origin = req.headers.origin || req.headers.referer;
    if (!origin) {
      return res.status(403).json({ error: 'CSRF Protection: Missing Origin/Referer header' });
    }

    try {
      const originUrl = new URL(origin);
      const allowedUrl = new URL(FRONTEND_URL);

      if (originUrl.origin !== allowedUrl.origin) {
        return res.status(403).json({ error: 'CSRF Protection: Origin mismatch' });
      }
    } catch (e) {
      return res.status(403).json({ error: 'CSRF Protection: Invalid Origin/Referer header' });
    }
  }
  next();
});

// 5. Routes
app.use('/api/auth', authRoutes);
app.use('/api/vault', vaultRoutes);
app.use('/api/enterprise', enterpriseRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/files', filesRoutes);
app.use('/api/integrity', integrityRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date() });
});

// The web app: hashed asset files never change, so browsers may cache them for
// a year; index.html is always re-checked so a new deploy shows up at once.
if (serveFrontend) {
  app.use(
    '/assets',
    express.static(path.join(FRONTEND_DIST!, 'assets'), { immutable: true, maxAge: '1y', index: false, fallthrough: false })
  );
  app.use(express.static(FRONTEND_DIST!, { index: false, maxAge: '1h' }));
  // The build puts a CSP <meta> tag in index.html for static hosts. Here the
  // CSP header above already covers the page, and it knows origins the build
  // can't (the file bucket), while a browser enforces both policies. So the
  // page is served without the tag and the header alone applies.
  const indexHtml = readFileSync(path.join(FRONTEND_DIST!, 'index.html'), 'utf8').replace(
    /\s*<meta http-equiv="Content-Security-Policy"[^>]*>/i,
    ''
  );
  // Any other page address (not /api) gets the app itself
  app.get(/^\/(?!api\/).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(indexHtml);
  });
}

// Unknown routes
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// 6. Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  // Malformed or oversized request bodies are client errors, not server errors
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  // A missing file under /assets (e.g. an old cached page asking for a file a new deploy replaced)
  if (err?.status === 404 || err?.statusCode === 404) {
    return res.status(404).json({ error: 'Not found' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

app.listen(PORT, () => {
  console.log(`NexLock Backend running secure on port ${PORT}`);
  if (serveFrontend) console.log(`Serving the web app from ${FRONTEND_DIST}`);
  else if (FRONTEND_DIST) console.warn(`FRONTEND_DIST is set but ${FRONTEND_DIST}/index.html was not found: API only`);
  startAnchorScheduler();
});
