import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Content-Security-Policy for the built app. Everything is served from this
// origin except API calls; there are no third-party scripts, styles or fonts.
// 'wasm-unsafe-eval' is required by hash-wasm (Argon2id runs as WebAssembly).
const buildCsp = (connectOrigins: string, { meta }: { meta: boolean }) =>
  [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${connectOrigins}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // frame-ancestors is ignored in a <meta> tag; it must be sent as a header
    ...(meta ? [] : ["frame-ancestors 'none'"]),
  ].join('; ')

// Production builds only: Vite's dev server injects inline scripts for HMR
const cspMetaPlugin = (csp: string): Plugin => ({
  name: 'nexlock-csp-meta',
  apply: 'build',
  transformIndexHtml: html =>
    html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
})

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // A relative API URL (/api) means same origin, already covered by 'self'
  const apiUrl = env.VITE_API_URL || 'http://localhost:5001/api'
  const apiOrigin = apiUrl.startsWith('/') ? '' : new URL(apiUrl).origin
  // The browser reads the anchor contract directly from this RPC, never via the API
  const rpcOrigin = env.VITE_ANCHOR_RPC_URL ? new URL(env.VITE_ANCHOR_RPC_URL).origin : ''
  const connectOrigins = [apiOrigin, rpcOrigin].filter(Boolean).join(' ')

  // Headers for `vite preview`. Mirror these on the production web server.
  const securityHeaders = {
    'Content-Security-Policy': buildCsp(connectOrigins, { meta: false }),
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  }

  return {
    plugins: [react(), cspMetaPlugin(buildCsp(connectOrigins, { meta: true }))],
    preview: { headers: securityHeaders },
    build: {
      // Never inline fonts as data: URLs: the CSP allows fonts only from 'self',
      // so small inlined font files would be blocked and fall back to system fonts
      assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined),
      rollupOptions: {
        output: {
          // Libraries change less often than the app: keep them in their own
          // files so the browser cache survives an app update
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-motion': ['framer-motion'],
          },
        },
      },
      // three.js (about 900 kB) is a lazy chunk loaded only with the 3D models
      chunkSizeWarningLimit: 1000,
    },
  }
})
