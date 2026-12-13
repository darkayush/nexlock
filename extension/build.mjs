// Builds the extension into dist/ (the folder to load in chrome://extensions).
//   npm run build          one build
//   npm run watch          rebuild on every change
//
// The crypto code is not copied: it is bundled from the web app
// (frontend/src/utils/crypto.ts and commitment.ts), so the extension and the
// website always derive keys and check the vault in exactly the same way.
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const outdir = 'dist';

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });
const copyStatic = () => {
  cpSync('src/static', outdir, { recursive: true });
  cpSync('icons', `${outdir}/icons`, { recursive: true });
};
copyStatic();

const common = {
  bundle: true,
  target: 'chrome116',
  // Readable output: store reviewers (and you) can see exactly what runs
  minify: false,
  sourcemap: false,
  legalComments: 'inline',
  logLevel: 'info',
};

const builds = [
  // Pages and injected scripts run as plain scripts
  { entryPoints: ['src/popup.ts', 'src/offscreen.ts', 'src/content.ts'], format: 'iife', outdir },
  // The service worker is declared as a module in manifest.json
  { entryPoints: ['src/background.ts'], format: 'esm', outdir },
];

if (watch) {
  for (const b of builds) await (await esbuild.context({ ...common, ...b })).watch();
  console.log('Watching for changes (static files are copied once; restart after editing them)');
} else {
  await Promise.all(builds.map(b => esbuild.build({ ...common, ...b })));
  console.log(`Built into ${outdir}/ - load this folder in chrome://extensions`);
}
