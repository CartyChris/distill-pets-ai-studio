import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import tailwindConfig from '../tailwind.config.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(process.argv[2] || path.join(root, 'build', 'Distill-Pets-Studio.html'));
const common = {
  absWorkingDir: root,
  bundle: true,
  write: false,
  target: ['safari17', 'chrome110', 'firefox120'],
  platform: 'browser',
  format: 'iife',
  minify: true,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
};

const [worker, loader] = await Promise.all([
  build({
    ...common,
    entryPoints: ['standalone/worker.js'],
    loader: { '.wasm': 'binary' },
  }),
  build({ ...common, entryPoints: ['standalone/loader.js'] }),
]);
const frontend = await build({
  ...common,
  entryPoints: ['standalone/entry.js'],
  loader: {'.py':'text','.txt':'text','.md':'text'},
  outdir: 'build/inline',
  metafile: true,
  define: { ...common.define, 'import.meta.url': 'document.baseURI' },
  plugins: [{
    name: 'standalone-edition',
    setup(plugin) {
      plugin.onResolve({ filter: /^\.\/api\.js$/ }, ({ importer }) => importer === path.join(root, 'src', 'app.js')
        ? { path: path.join(root, 'standalone', 'api.js') } : undefined);
      plugin.onResolve({ filter: /^\.\/learning-core\/client\.js$/ }, () => ({ path: path.join(root, 'standalone', 'core-client.js') }));
      plugin.onResolve({ filter: /^distill:embedded-worker$/ }, () => ({ path: 'worker', namespace: 'embedded' }));
      plugin.onLoad({ filter: /^worker$/, namespace: 'embedded' }, () => ({ contents: worker.outputFiles[0].text, loader: 'text' }));
    },
  }],
});

const script = frontend.outputFiles.find(file => file.path.endsWith('.js')).contents;
const boot = loader.outputFiles[0].text.trimEnd();
const payload = gzipSync(script, { level: 9 }).toString('base64');
const embedded = '<script id="distill-app-payload" type="application/octet-stream">' + payload + '</script>\n    <script>' + boot + '</script>';
const rawCSS = frontend.outputFiles.find(file => file.path.endsWith('.css')).text;
const css = (await postcss([
  tailwind({ ...tailwindConfig, content: tailwindConfig.content.map(pattern => path.resolve(root, pattern)) }),
  autoprefixer(),
]).process(rawCSS, { from: path.join(root, 'src/styles.css') })).css;
const [template, icon, rights, coreRights] = await Promise.all([
  readFile(path.join(root, 'index.html'), 'utf8'),
  readFile(path.join(root, 'public/icons/pip-192.png')),
  readFile(path.join(root, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8'),
  readFile(path.join(root, 'public/CORE_THIRD_PARTY_NOTICES.txt'), 'utf8'),
]);
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  "connect-src https://openrouter.ai https://api.openai.com https://api.anthropic.com https://generativelanguage.googleapis.com https://integrate.api.nvidia.com",
  "img-src data: blob: https:",
  'font-src data:',
  'worker-src blob:',
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');
const inline = (value, type) => value.replace(new RegExp('<\\/' + type, 'gi'), '<\\/' + type);
if (/<\/script/i.test(boot)) throw Error('The bootstrap contains a raw HTML closing tag.');
if (Object.values(frontend.metafile.outputs).some(file => file.imports.some(entry => entry.external))) {
  throw Error('The standalone build has an external dependency.');
}
const html = template
  .replace(/<link\s+rel="(?:manifest|apple-touch-icon|icon)"[^>]*>\s*/g, '')
  .replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="' + policy + '">')
  .replace('<link rel="stylesheet" href="./src/styles.css" />', () =>
    '<link rel="icon" type="image/png" href="data:image/png;base64,' + icon.toString('base64') + '">\n    <style>' + inline(css, 'style') + '</style>')
  .replace('<script type="module" src="./src/main.ts"></script>', () => embedded);
if (!html.includes(embedded)) throw Error('Standalone bootstrap was not inserted.');
const shell = html.replace(embedded, '');
if (shell.includes('./src/') || shell.includes('/manifest.webmanifest')) throw Error('Unexpected relative asset in standalone shell.');
const notices = (rights + '\n\n' + coreRights).replace(/-->/g, '-- >');
await mkdir(path.dirname(output), { recursive: true });
const artifact = html.replace('<!doctype html>', () => '<!doctype html>\n<!--\n' +
  'Distill Pets AI Studio · CartyChris, creator and product lead.\n' +
  'Codex implementation assistance.\n\n' + notices + '\n-->');
await writeFile(output, artifact);
console.log(`Wrote ${output} (${(Buffer.byteLength(artifact, 'utf8') / 1024 / 1024).toFixed(2)} MiB).`);
