/* App-shell cache so Chrome treats Wrap Studio as installable.
   Tesla template and vehicle PNGs are cached after the first successful fetch,
   so the overlay still works offline. */
const CACHE = 'wrap-studio-v2'
const TESLA_HOST = 'raw.githubusercontent.com'
const TESLA_PREFIX = '/teslamotors/custom-wraps/'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(['./', './index.html', './manifest.webmanifest'])),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  )
  self.clients.claim()
})

function isTeslaAsset(url) {
  return url.hostname === TESLA_HOST && url.pathname.startsWith(TESLA_PREFIX)
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  const sameOrigin = url.origin === self.location.origin
  if (!sameOrigin && !isTeslaAsset(url)) return

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      try {
        const res = await fetch(event.request)
        if (res.ok) cache.put(event.request, res.clone())
        return res
      } catch {
        const cached = await cache.match(event.request)
        if (cached) return cached
        if (event.request.mode === 'navigate') {
          return (await cache.match('./')) || (await cache.match('./index.html'))
        }
        throw new Error('offline')
      }
    })(),
  )
})
