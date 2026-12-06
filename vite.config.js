import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { APP_FEATURES } from './src/app-features.js';
import { glitchReportArchive } from './tools/glitch-report-middleware.js';

const installFiles = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/og-image.png'];
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const versionFiles = [
  'index.html', 'controller.html', 'package-lock.json', 'vite.config.js',
  ...readdirSync(new URL('./src', import.meta.url)).filter(file => file.endsWith('.js')).sort().map(file => 'src/' + file),
];
const gameHash = createHash('sha256');
for (const file of versionFiles) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  gameHash.update(file).update('\0').update(source).update('\0');
}
const gameVersion = `${version}-online3+${gameHash.digest('hex').slice(0, 12)}`;

const installableBuild = {
  name: 'palwal-installable-build',
  transformIndexHtml(html, context) {
    if (!APP_FEATURES.installable) html = html.replace(/^<link rel="(?:manifest|apple-touch-icon)"[^>]*>\n/gm, '');
    if (!APP_FEATURES.sharePreview) html = html.replace(/^<meta (?:property="og:|name="twitter:)[^>]*>\n/gm, '');
    const deployUrl = process.env.DEPLOY_PRIME_URL || process.env.URL;
    if (!deployUrl || !context.filename.endsWith('index.html')) return html;
    return html.replaceAll('content="/og-image.png"', 'content="' + new URL('/og-image.png', deployUrl).href + '"');
  },
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      if (!APP_FEATURES.installable) return;
      const shell = ['/index.html', '/controller.html', ...installFiles];
      for (const file of Object.keys(bundle)) if (file.startsWith('assets/')) shell.push('/' + file);
      const worker = readFileSync(new URL('./tools/service-worker.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(worker);
      for (const file of shell) {
        const output = bundle[file.slice(1)];
        hash.update(file);
        if (output) hash.update(output.type === 'chunk' ? output.code : output.source);
        else if (installFiles.includes(file)) hash.update(readFileSync(new URL('./public' + file, import.meta.url)));
      }
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: 'const BUILD_VERSION=' + JSON.stringify(hash.digest('hex').slice(0, 16)) +
          ';const SHELL_FILES=' + JSON.stringify(shell) + ';\n' + worker,
      });
    },
  },
};

export default defineConfig(({ command, isPreview }) => ({
  define: {
    __GAME_VERSION__: JSON.stringify(gameVersion),
    __GLITCH_REPORT_FOLDER__: JSON.stringify(command === 'serve' && !isPreview),
  },
  plugins: [installableBuild, APP_FEATURES.glitchReportFolder && glitchReportArchive(
    process.env.PALWAL_GLITCH_REPORT_DIR ? resolve(process.env.PALWAL_GLITCH_REPORT_DIR) : undefined,
  )],
  build: {
    target: 'es2020',
    license: true,
    rolldownOptions: {
      input: {
        game: fileURLToPath(new URL('./index.html', import.meta.url)),
        controller: fileURLToPath(new URL('./controller.html', import.meta.url)),
      },
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /\/three\/build\/three\.core\.js$/ },
            { name: 'three-webgl', test: /\/three\/build\/three\.module\.js$/ },
          ],
        },
      },
    },
  },
}));
