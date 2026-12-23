// usage: node pack.mjs in.glb out.glb   strips textures, welds, quantizes, adds coarser index lists for the skier
import { createRequire } from 'module'; import { pathToFileURL } from 'url';
const req = createRequire(process.env.MODS + '/x.js'), im = n => import(pathToFileURL(req.resolve(n)));
const { NodeIO } = await im('@gltf-transform/core'), { weld, quantize, prune, dedup } = await im('@gltf-transform/functions'), { KHRMeshQuantization } = await im('@gltf-transform/extensions');
const io = new NodeIO().registerExtensions([KHRMeshQuantization]), d = await io.read(process.argv[2]);
for (const t of d.getRoot().listTextures()) t.dispose();
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const mat = p.getMaterial()?.getName(); if (!['Head', 'Jacket', 'Pants', 'Ski', 'Foliage', 'Trunk'].includes(mat)) p.setAttribute('TEXCOORD_0', null); if (['Head', 'Jacket', 'Pants', 'Ski'].includes(mat)) p.setAttribute('COLOR_0', null); }
await d.transform(weld(), dedup({ propertyTypes: ['Accessor'] }), prune({ keepAttributes: true, keepLeaves: true }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 13, quantizeColor: 8, quantizeWeight: 8 }));
// Coarser index lists for the skier, over the same vertices: lod1 stays within 2 mm of the full shape, lod2 within 11 mm. The game finds them by accessor name.
if (d.getRoot().listSkins().length) {
  const { MeshoptSimplifier: M } = await im('meshoptimizer'); await M.ready; const buf = d.getRoot().listBuffers()[0];
  for (const n of d.getRoot().listNodes()) { const m = n.getMesh(); if (!m || !n.getSkin()) continue; const p = m.listPrimitives()[0], mat = p.getMaterial().getName(), P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), T = p.getAttribute('TEXCOORD_0'), C = P.getCount(), k = n.getScale()[0], ix = new Uint32Array(p.getIndices().getArray()), v = [], pos = new Float32Array(C * 3), att = new Float32Array(C * 5);
    for (let i = 0; i < C; i++) { P.getElement(i, v); pos.set([v[0] * k, v[1] * k, v[2] * k], i * 3); N.getElement(i, v); att.set(v.slice(0, 3), i * 5); if (T) { T.getElement(i, v); att.set(v.slice(0, 2), i * 5 + 3); } }
    const strand = q => { const o = []; for (let i = 0; i < ix.length; i += 3) if (Math.floor(ix[i] / 5) % q === 0) o.push(ix[i], ix[i + 1], ix[i + 2]); return new Uint32Array(o); }, cnt = [ix.length / 3];
    [[.002, .12, 3], [.011, .03, 12]].forEach(([err, least, q], l) => { let o; if (mat === 'Hair') o = strand(q); else [o] = M.simplifyWithAttributes(ix, pos, 3, att, 5, [.004, .004, .004, T ? .02 : 0, T ? .02 : 0], null, Math.floor(ix.length * least / 3) * 3, err, ['ErrorAbsolute']); cnt.push(o.length / 3); d.createAccessor(`lod${l + 1}:${n.getName()}`, buf).setType('SCALAR').setArray(C < 65536 ? new Uint16Array(o) : new Uint32Array(o)); }); console.log(n.getName(), cnt.join(' > ')); }
}
await io.write(process.argv[3], d);
for (const m of d.getRoot().listMeshes()) console.log(m.getName(), m.listPrimitives().map(p => p.getMaterial()?.getName() + ':' + p.getAttribute('POSITION').getCount() + '/' + p.getIndices().getCount() / 3).join(' '));
