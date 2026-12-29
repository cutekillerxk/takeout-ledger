import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const bundle = async (entry, define = {}) => (await build({
  entryPoints: [entry], bundle: true, write: false, minify: true, target: 'es2022',
  platform: 'browser', charset: 'utf8', define, legalComments: 'none',
})).outputFiles[0].text;

const digest = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
const template = (await readFile('src/template.html', 'utf8')).replaceAll('\r\n', '\n');
const icon = await readFile('src/icon.svg', 'utf8');
const worker = await bundle('src/thread.ts');
const script = await bundle('src/main.ts', { WORKER_SOURCE: JSON.stringify(worker), LOGO_SOURCE: JSON.stringify(icon) });
const style = await bundle('src/style.css');
if (/<\/script/i.test(script) || /<\/style/i.test(style)) throw Error('Unsafe inline bundle');
const policy = [
  "default-src 'none'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'",
  "worker-src blob:", "img-src data:", "script-src " + digest(script), "style-src " + digest(style),
].join('; ');
const html = template.replace('@@CSP@@', () => policy)
  .replace('@@ICON@@', () => encodeURIComponent(icon))
  .replace('@@STYLE@@', () => style)
  .replace('@@SCRIPT@@', () => script);
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);
console.log('Built dist/index.html (' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' KiB, self-contained)');
