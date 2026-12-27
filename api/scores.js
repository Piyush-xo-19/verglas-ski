// The world leaderboard on Vercel: one private file in Blob storage, and the Runtime Cache in front of it. The rules are in server/scores.js.
import { getCache, waitUntil } from '@vercel/functions';
import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { Conflict, scores } from '../server/scores.js';
import hidden from '../server/hidden.js';

const FILE = 'scores.json', opt = { access: 'private' };
const store = {
  async read() { const r = await get(FILE, { ...opt, useCache: false }); return r && r.stream ? { text: await new Response(r.stream).text(), etag: r.blob.etag.replace(/^W\//, '') } : null; },
  async write(text, etag) {
    try { return (await put(FILE, text, { ...opt, contentType: 'application/json', cacheControlMaxAge: 60, ...(etag ? { allowOverwrite: true, ifMatch: etag } : {}) })).etag.replace(/^W\//, ''); }
    catch (e) { if (e instanceof BlobPreconditionFailedError || !etag && /already exists/i.test(e?.message)) throw new Conflict(e.message); throw e; }
  }
};
let cache = null; try { cache = getCache(); } catch { /* without it every instance reads the file for itself */ }
const answer = scores({ store, cache, hidden, later: waitUntil });
export const GET = answer, POST = answer;
