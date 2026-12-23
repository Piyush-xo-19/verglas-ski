// usage: node pack.mjs in.glb out.glb   strips textures, welds, quantizes
import { createRequire } from 'module'; import { pathToFileURL } from 'url';
const req = createRequire(process.env.MODS + '/x.js'), im = n => import(pathToFileURL(req.resolve(n)));
const { NodeIO } = await im('@gltf-transform/core'), { weld, quantize, prune, dedup } = await im('@gltf-transform/functions'), { KHRMeshQuantization } = await im('@gltf-transform/extensions');
const io = new NodeIO().registerExtensions([KHRMeshQuantization]), d = await io.read(process.argv[2]);
for (const t of d.getRoot().listTextures()) t.dispose();
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const mat = p.getMaterial()?.getName(); if (!['Head', 'Jacket', 'Pants', 'Ski', 'Foliage', 'Trunk'].includes(mat)) p.setAttribute('TEXCOORD_0', null); if (['Head', 'Jacket', 'Pants', 'Ski'].includes(mat)) p.setAttribute('COLOR_0', null); }
await d.transform(weld(), dedup({ propertyTypes: ['Accessor'] }), prune({ keepAttributes: true, keepLeaves: true }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 13, quantizeColor: 8, quantizeWeight: 8 }));
await io.write(process.argv[3], d);
for (const m of d.getRoot().listMeshes()) console.log(m.getName(), m.listPrimitives().map(p => p.getMaterial()?.getName() + ':' + p.getAttribute('POSITION').getCount() + '/' + p.getIndices().getCount() / 3).join(' '));
