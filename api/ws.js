// The meeting point for co-op: a WebSocket on a Vercel Function. The rules of a room are in server/rooms.js.
import http from 'node:http';
import { getCache } from '@vercel/functions';
import { attach } from '../server/rooms.js';

const server = http.createServer((q, a) => { a.writeHead(426, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); a.end('VERGLAS co-op. This address speaks WebSocket only.\n'); });
let cache = null; try { cache = getCache(); } catch { /* without it, players still meet on the same instance */ }
attach(server, { cache });
export default server;
