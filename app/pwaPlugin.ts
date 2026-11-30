import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'

const STATIC_PUBLIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
]

function buildServiceWorkerSource(
  cacheName: string,
  criticalUrls: string[],
  optionalUrls: string[],
): string {
  return `/* Service Worker generado automáticamente para Agenda AGENTX (iOS Safari + Offline) */
const CACHE_PREFIX = 'agenda-agentx-';
const CACHE_NAME = ${JSON.stringify(cacheName)};
const CRITICAL_URLS = ${JSON.stringify(criticalUrls, null, 2)};
const OPTIONAL_URLS = ${JSON.stringify(optionalUrls, null, 2)};
const NAVIGATION_TIMEOUT_MS = 4000;

function createCleanHtmlResponse(htmlText) {
  return new Response(htmlText, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}

async function fetchValidHtmlText(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (!response || response.status !== 200 || response.type !== 'basic') {
      return null;
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) {
      return null;
    }
    const text = await response.text();
    if (!text.includes('<div id="root">') || !text.includes('Agenda AGENTX')) {
      return null;
    }
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function cacheAssetByPath(cache, pathname, request) {
  const response = await fetch(request);
  if (!response || response.status !== 200 || response.type !== 'basic') {
    throw new Error('Invalid asset response for ' + pathname);
  }
  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  const body = await response.arrayBuffer();
  const cleanResponse = new Response(body, {
    status: 200,
    headers: { 'Content-Type': contentType },
  });
  await cache.put(pathname, cleanResponse);
}

self.addEventListener('install', (event) => {
  const isFirstInstall = !self.registration.active;

  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // 1. Precarga estricta del HTML principal
      const htmlText = await fetchValidHtmlText(
        new Request('/index.html', { cache: 'reload' }),
        NAVIGATION_TIMEOUT_MS,
      );
      if (!htmlText) {
        throw new Error('No se pudo precargar el HTML principal de Agenda AGENTX');
      }
      await cache.put('/index.html', createCleanHtmlResponse(htmlText));
      await cache.put('/', createCleanHtmlResponse(htmlText));

      // 2. Precarga estricta de los bundles JS/CSS críticos
      await Promise.all(
        CRITICAL_URLS.filter((url) => url !== '/' && url !== '/index.html').map((url) =>
          cacheAssetByPath(cache, url, new Request(url, { cache: 'reload' })),
        ),
      );

      // 3. Precarga complementaria de iconos y manifest
      await Promise.all(
        OPTIONAL_URLS.map(async (url) => {
          try {
            await cacheAssetByPath(cache, url, new Request(url, { cache: 'reload' }));
          } catch {
            // No bloquear la instalación si un icono secundario falla temporalmente
          }
        }),
      );

      if (isFirstInstall) {
        await self.skipWaiting();
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  const isHtmlNavigation =
    request.mode === 'navigate' &&
    (!url.pathname.includes('.') || url.pathname.endsWith('.html'));

  if (isHtmlNavigation) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedShell =
          (await cache.match('/index.html', { ignoreVary: true })) ||
          (await cache.match('/', { ignoreVary: true })) ||
          (await caches.match('/index.html', { ignoreVary: true }));

        if (cachedShell) {
          // Cache-First para arranque instantáneo offline en iOS + revalidación en segundo plano
          event.waitUntil(
            (async () => {
              const freshHtml = await fetchValidHtmlText(
                new Request('/index.html', { cache: 'no-cache' }),
                NAVIGATION_TIMEOUT_MS,
              );
              if (freshHtml) {
                await cache.put('/index.html', createCleanHtmlResponse(freshHtml));
                await cache.put('/', createCleanHtmlResponse(freshHtml));
              }
            })(),
          );
          return cachedShell;
        }

        const networkHtml = await fetchValidHtmlText(request, NAVIGATION_TIMEOUT_MS);
        if (networkHtml) {
          await cache.put('/index.html', createCleanHtmlResponse(networkHtml));
          await cache.put('/', createCleanHtmlResponse(networkHtml));
          return createCleanHtmlResponse(networkHtml);
        }

        return new Response('Sin conexión y sin copia local disponible.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match(url.pathname, { ignoreVary: true })) ||
        (await cache.match(request, { ignoreVary: true }));
      if (cached) {
        return cached;
      }

      const response = await fetch(request);
      if (response && response.status === 200 && response.type === 'basic') {
        const contentType = response.headers.get('content-type') || 'application/octet-stream';
        const body = await response.arrayBuffer();
        const cleanResponse = new Response(body, {
          status: 200,
          headers: { 'Content-Type': contentType },
        });
        await cache.put(url.pathname, cleanResponse.clone());
        return cleanResponse;
      }
      return response;
    })(),
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Agenda AGENTX',
    body: 'Tienes un recordatorio pendiente.',
    url: '/',
    tag: 'agenda-agentx-reminder',
    itemType: null,
    itemId: null,
    date: null,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  // Safari iOS exige que cada evento push muestre una notificación visible de inmediato
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Agenda AGENTX', {
      body: payload.body || 'Tienes un recordatorio pendiente.',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag || 'agenda-agentx-reminder',
      renotify: false,
      data: {
        url: payload.url || '/',
        itemType: payload.itemType || null,
        itemId: payload.itemId || null,
        date: payload.date || null,
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin)) {
          await client.focus();
          client.postMessage({
            type: 'NOTIFICATION_NAVIGATE',
            payload: data,
          });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
`
}

export function agendaPwaPlugin(): Plugin {
  return {
    name: 'agenda-agentx-pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      const hash = createHash('sha256')
      const criticalSet = new Set<string>(['/', '/index.html'])
      const optionalSet = new Set<string>(
        STATIC_PUBLIC_ASSETS.filter((url) => url !== '/' && url !== '/index.html'),
      )

      const sortedEntries = Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))
      for (const [fileName, output] of sortedEntries) {
        if (fileName.endsWith('.map') || fileName === 'sw.js') continue
        const publicPath = `/${fileName}`
        if (
          fileName === 'index.html' ||
          fileName.endsWith('.js') ||
          fileName.endsWith('.css')
        ) {
          criticalSet.add(publicPath)
        } else {
          optionalSet.add(publicPath)
        }

        hash.update(fileName)
        if (output.type === 'chunk') {
          hash.update(output.code)
        } else {
          hash.update(output.source)
        }
      }

      const versionHash = hash.digest('hex').slice(0, 10)
      const cacheName = `agenda-agentx-${versionHash}`
      const criticalUrls = Array.from(criticalSet).sort()
      const optionalUrls = Array.from(optionalSet).sort()

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(cacheName, criticalUrls, optionalUrls),
      })
    },
  }
}
