import { build } from 'esbuild';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const entryPoints = [
  { in: 'src/background/index.js', out: 'extension/background/background.js' },
  { in: 'src/popup/index.js', out: 'extension/popup/popup.js' },
  { in: 'src/sidepanel/index.js', out: 'extension/sidepanel/sidepanel.js' },
  { in: 'src/welcome/index.js', out: 'extension/welcome/welcome.js' },
  { in: 'src/manager/live_manager.js', out: 'extension/manager/live_manager.js' },
  { in: 'src/manager/live_preview.js', out: 'extension/manager/live_preview.js' },
  { in: 'src/session/main_entry.js', out: 'extension/content/session/session_recorder_main.js' },
  { in: 'src/session/ui_entry.js', out: 'extension/content/session/session_ui_isolated.js' },
  { in: 'src/social/main_entry.js', out: 'extension/content/social/social_tap_main.js' },
  { in: 'src/social/ui_entry.js', out: 'extension/content/social/social_ui_isolated.js' },
  { in: 'src/tiktok/main_entry.js', out: 'extension/content/tiktok/tiktok_tap_main.js' },
  { in: 'src/tiktok/ui_entry.js', out: 'extension/content/tiktok/tiktok_ui_isolated.js' },
  { in: 'src/platforms/main_entry.js', out: 'extension/content/platforms/platforms_tap_main.js' },
  { in: 'src/platforms/ui_entry.js', out: 'extension/content/platforms/platforms_ui_isolated.js' },
  { in: 'src/universal/ui_entry.js', out: 'extension/content/universal/universal_ui.js' }
];

async function runBuild() {
  const start = Date.now();
  await Promise.all(
    entryPoints.map((entry) =>
      build({
        entryPoints: [resolve(rootDir, entry.in)],
        outfile: resolve(rootDir, entry.out),
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: ['chrome120'],
        minify: false,
        charset: 'utf8',
        legalComments: 'none',
        banner: { js: '/* Built by Stream Studio Pro esbuild pipeline (do not edit bundle directly; edit src/) */' }
      })
    )
  );
  process.stdout.write(`Built ${entryPoints.length} extension bundles in ${Date.now() - start}ms\n`);
}

runBuild().catch((err) => {
  process.stderr.write(`Build failed: ${err?.message || err}\n`);
  process.exit(1);
});
