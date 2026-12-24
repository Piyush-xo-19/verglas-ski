// Packs the layers of the loading screen as WebP, cut to the rows that hold something, and prints where they stand (the values at #load in style.css).
// usage: MODS=<dir with node_modules/sharp> node tools/dawn/pack.mjs <dir>
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), out = path.join(root, 'assets/dawn'), sharp = createRequire(path.join(process.env.MODS || root, 'x.js'))('sharp'); fs.mkdirSync(out, { recursive: true }); let sum = 0;
for (const [k, dir] of [['w', 'wide'], ['t', 'tall']]) {
  const d = path.join(process.argv[2], dir), box = JSON.parse(fs.readFileSync(path.join(d, 'box.json'), 'utf8')), at = [];
  const put = async (n, src, rows, width, quality) => { let i = sharp(path.join(d, src + '.png')); const m = await i.metadata(); if (rows) i = i.extract({ left: 0, top: rows[0], width: m.width, height: rows[1] - rows[0] }); const f = path.join(out, `${k}-${n}.webp`); await (width ? i.resize(width) : i).webp(quality ? { quality, alphaQuality: 90, effort: 6, smartSubsample: true } : { lossless: true, effort: 6 }).toFile(f); sum += fs.statSync(f).size; };
  // dark snow shows the blocks of the compression first, so the night gets the best quality
  for (const [i, n] of ['night', 'glow', 'sun'].entries()) { await put(`sky${i}`, `sky_${n}`, null, k === 't' ? 220 : 400, 0); await put(`far${i}`, `range_${n}`, box.far, 0, i ? 84 : 90); await put(`near${i}`, `ridge_${n}`, box.near, 0, i ? 92 : 100); }
  await put('light', 'light', box.light, 0, 84); for (const [v, n] of [['f', 'far'], ['n', 'near'], ['l', 'light']]) at.push(`--${v}t: ${(box[n][0] / box.h * 100).toFixed(3)}%; --${v}h: ${((box[n][1] - box[n][0]) / box.h * 100).toFixed(3)}%;`); console.log(dir, at.join(' '));
}
console.log(Math.round(sum / 1024) + ' KB');
