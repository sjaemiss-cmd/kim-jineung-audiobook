'use strict';
const shell = 'kim-llm-season1-shell-v3';
const tracks = 'kim-llm-tracks-v1';
const pages = ['./','index.html','reader.css','library.js','player.js'];
for (let i=1;i<=5;i++) {
  const n = String(i).padStart(2,'0');
  pages.push('lesson-'+n+'.html','script-'+n+'.html');
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(shell);
  await cache.addAll(pages.map(path => new Request(path,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await caches.delete('kim-llm-season1-shell-v1');
  await caches.delete('kim-llm-season1-shell-v2');
  await self.clients.claim();
})()));
async function serveTrack(req) {
  const hit = await (await caches.open(tracks)).match(req.url,{ignoreVary:true});
  if (!hit) return fetch(req);
  const range = req.headers.get('Range');
  if (!range) return hit;
  const blob = await hit.blob();
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+blob.size}});
  const start = match[1] ? Number(match[1]) : Math.max(0,blob.size-Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]),blob.size-1) : blob.size-1;
  if (start > end || start >= blob.size) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+blob.size}});
  return new Response(blob.slice(start,end+1),{status:206,headers:{'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+blob.size,'Content-Length':String(end-start+1)}});
}
self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  if (url.pathname.endsWith('.mp3')) { event.respondWith(serveTrack(req)); return; }
  event.respondWith((async () => (await (await caches.open(shell)).match(req,{ignoreSearch:true})) || fetch(req))());
});
