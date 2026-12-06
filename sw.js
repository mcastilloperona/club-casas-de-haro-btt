const VERSION = 'cdh-btt-pwa-v9-privacy';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch { /* Always show a visible notification. */ }
  const target = new URL(data.url || 'socios/', self.registration.scope);
  const url = target.origin === self.location.origin && target.pathname.startsWith('/socios/') ? target.href : new URL('socios/', self.registration.scope).href;
  // Keep personal data and route/chat text off the device's lock screen,
  // including notifications queued before this privacy update.
  event.waitUntil(self.registration.showNotification('Casas de Haro BTT', {
    body: 'Tienes novedades. Abre el área de socios para consultarlas.',
    icon: new URL('icon-192.png', self.registration.scope).href,
    badge: new URL('assets/icon-maskable-512.png', self.registration.scope).href,
    tag: data.tag || 'club-notice',
    data: { url },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || 'socios/', self.registration.scope);
  const url = target.origin === self.location.origin && target.pathname.startsWith('/socios/') ? target.href : new URL('socios/', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).pathname.startsWith('/socios/'));
    if (existing) { await existing.navigate(url); return existing.focus(); }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

function isProductionPage(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith(new URL('salir/', self.registration.scope).pathname)) return false;
  if (url.pathname.startsWith(new URL('v14/', self.registration.scope).pathname)) return false;
  if (url.pathname.startsWith(new URL('gestion-master/', self.registration.scope).pathname)) return false;
  return true;
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Stop retired metrics even when an older page remains open during upgrade.
  if (['static.cloudflareinsights.com', 'cloudflareinsights.com', 'casas-de-haro-visitas.castillo-perona.workers.dev'].includes(url.hostname)) {
    event.respondWith(Promise.resolve(new Response(null, { status: 204 })));
    return;
  }
  if (event.request.method !== 'GET') return;

  if (event.request.mode === 'navigate' && isProductionPage(url)) {
    event.respondWith(fetch(event.request, { cache: 'no-cache' }));
    return;
  }

  const isDynamicAsset = url.origin === self.location.origin && (
    url.pathname.endsWith('/assets/v13.js') ||
    url.pathname.endsWith('/assets/colaboradores.js') ||
    url.pathname.endsWith('/assets/visit-counter.js') ||
    url.pathname.startsWith('/data/')
  );

  if (isDynamicAsset) {
    event.respondWith(fetch(event.request, { cache: 'reload' }));
    return;
  }

  event.respondWith(fetch(event.request));
});

