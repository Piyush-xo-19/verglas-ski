// Runs on Vercel at each deployment: every address of an asset or a library file gets the hash of the file's content, so
// that browsers may keep it for a year (vercel.json) and still take the new one the moment it changes. Unchanged files stay cached.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const root = process.argv[2] || (process.env.VERCEL ? path.join(path.dirname(fileURLToPath(import.meta.url)), '..') : null);
if (!root) { console.log('stamp: only on Vercel, or give the folder of a copy'); process.exit(0); }   // never rewrite the sources by accident
const at = f => path.join(root, f), hash = f => createHash('sha256').update(fs.readFileSync(at(f))).digest('hex').slice(0, 10);
const list = d => fs.readdirSync(at(d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? list(`${d}/${e.name}`) : [`${d}/${e.name}`]);
const assets = Object.fromEntries(list('assets').map(f => [f, hash(f)])), vendor = list('vendor').filter(f => f.endsWith('.js'));
const edit = (f, fn) => fs.writeFileSync(at(f), fn(fs.readFileSync(at(f), 'utf8')));
const tag = s => s.replace(/assets\/[\w./-]+\.(?:woff2|webp)/g, m => assets[m] ? `${m}?v=${assets[m]}` : m);
const map = { three: `./vendor/three.module.js?v=${hash('vendor/three.module.js')}`, ...Object.fromEntries(vendor.map(f => [`./${f}`, `./${f}?v=${hash(f)}`])) };
const versions = Object.fromEntries(Object.entries(assets).filter(([f]) => ['assets', 'assets/peaks'].includes(path.dirname(f))).map(([f, h]) => [f.slice(7), h]));
edit('index.html', s => { const out = tag(s).replace(/<script type="importmap">.*?<\/script>/s, () => `<script>window.__v=${JSON.stringify(versions)}</script>\n<script type="importmap">${JSON.stringify({ imports: map })}</script>`); if (out === tag(s)) throw new Error('stamp: no import map in index.html'); return out; });
edit('style.css', tag);
console.log(`stamp: ${Object.keys(assets).length} assets, ${vendor.length} library files`);
