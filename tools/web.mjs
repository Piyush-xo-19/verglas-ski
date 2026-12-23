// Copies the game for static hosts that will not serve .bin or .glb files: those assets become small scripts that fill window.__pack.
// usage: node tools/web.mjs <out dir>
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = process.argv[2]; if (!out) throw new Error('give an output folder');
for (const d of ['index.html', 'style.css', 'src', 'vendor', 'assets']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
fs.renameSync(path.join(out, 'vendor/THREE-LICENSE'), path.join(out, 'vendor/THREE-LICENSE.txt')); fs.mkdirSync(path.join(out, 'pack'), { recursive: true });
const tags = fs.readdirSync(path.join(out, 'assets')).filter(f => /\.(bin|glb)$/.test(f)).map(f => { const p = path.join(out, 'assets', f), n = f.replace('.', '-') + '.js'; fs.writeFileSync(path.join(out, 'pack', n), `(window.__pack ||= {})[${JSON.stringify(f)}] = ${JSON.stringify(fs.readFileSync(p).toString('base64'))};\n`); fs.rmSync(p); return `<script defer src="pack/${n}"></script>`; });
const h = path.join(out, 'index.html'); fs.writeFileSync(h, fs.readFileSync(h, 'utf8').replace('<script type="module"', () => tags.join('\n') + '\n<script type="module"'));
