// Packs the whole game into one HTML file that opens from disk, no server needed.
// usage: MODS=<dir with node_modules/esbuild> node tools/single.mjs [out.html]
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = process.argv[2] || path.join(root, 'verglas-offline.html');
const { build } = createRequire(path.join(process.env.MODS || root, 'x.js'))('esbuild');
const js = (await build({ entryPoints: [path.join(root, 'src/main.js')], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'inline', alias: { three: path.join(root, 'vendor/three.module.js') } })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const b64 = f => fs.readFileSync(path.join(root, f)).toString('base64'), pack = Object.fromEntries(fs.readdirSync(path.join(root, 'assets')).filter(f => /\.(glb|bin|webp|json)$/.test(f)).map(f => [f, b64('assets/' + f)]));
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8').replace(/url\((['"]?)([^)'"]+\.woff2)\1\)/g, (_, q, f) => `url(data:font/woff2;base64,${b64(f)})`);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<link rel="preload"[^>]*>\n?/g, '').replace(/(src|srcset)="(assets\/dawn\/[^"]+)"/g, (_, k, f) => `${k}="data:image/webp;base64,${b64(f)}"`).replace('<script type="module" src="src/dawn.js"></script>\n', '').replace('<script type="module" src="src/visits.js"></script>\n', '').replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`).replace(/<script type="importmap">.*?<\/script>\n?/s, '').replace(/<script type="module"[^>]*><\/script>/, () => `<script>window.__pack=${JSON.stringify(pack)}</script>\n<script>${js}</script>`);
fs.writeFileSync(out, html); console.log(out, (html.length / 1048576).toFixed(1) + ' MB');
