import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && !['sw.js', 'metadata.json'].includes(entry.name))
  .map((entry) => join(entry.parentPath, entry.name).slice('dist/'.length))
  .sort();

const hash = createHash('sha256');
for (const file of files) {
  hash.update(file);
  hash.update(await readFile(join('dist', file)));
}

const worker = `
const prefix = 'our-finance-';
const cacheName = prefix + '${hash.digest('hex').slice(0, 16)}';
const assets = ${JSON.stringify(files.map((file) => './' + file))};
const shell = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) =>
    cache.addAll(assets.map((asset) => new Request(new URL(asset, self.registration.scope), { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (request.mode === 'navigate') {
      try {
        return await fetch(request);
      } catch {
        return (await cache.match(shell)) ?? Response.error();
      }
    }
    return (await cache.match(request)) ?? fetch(request);
  })());
});
`;

await writeFile('dist/sw.js', worker.trimStart());
console.log(`Service worker generated for ${files.length} assets.`);
