const VERSION = 'cdh-btt-pwa-v10-public-news';
const CLOUDFLARE_TOKEN = 'aefb84cd8fa546bda853ceec721b8746';
const CLOUDFLARE_SNIPPET = `<!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "${CLOUDFLARE_TOKEN}"}'></script><!-- End Cloudflare Web Analytics -->`;
const VISIT_COUNTER_SNIPPET = `<script src="${new URL("assets/visit-counter.js?v=20260913-1", self.registration.scope).pathname}" defer></script>`;

self.addEventListener('install', () => {
  self.skipWaiting();
});

function notificationUrl(value) {
  try {
    const target = new URL(value || 'socios/', self.registration.scope);
    if (target.origin === self.location.origin &&
        (target.pathname.startsWith('/socios/') || target.pathname === '/news.html')) return target.href;
  } catch { /* Invalid destinations fall back to the club app. */ }
  return new URL('socios/', self.registration.scope).href;
}

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch { /* Always show a visible notification. */ }
  const url = notificationUrl(data.url);
  const notification = self.registration.showNotification(data.title || 'Casas de Haro BTT', {
    body: data.body || 'Tienes novedades en el club.',
    icon: new URL('icon-192.png', self.registration.scope).href,
    badge: new URL('assets/icon-maskable-512.png', self.registration.scope).href,
    tag: data.tag || 'club-notice',
    data: { url },
  });
  const badge = data.news === true && self.navigator?.setAppBadge
    ? self.navigator.setAppBadge().catch(() => {}) : Promise.resolve();
  event.waitUntil(Promise.all([notification, badge]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = notificationUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const destination = new URL(url).pathname;
    const existing = windows.find(client => {
      const page = new URL(client.url);
      return page.origin === self.location.origin && (destination === '/news.html' ? page.pathname === destination : page.pathname.startsWith('/socios/'));
    });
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

async function withProductionEnhancements(request) {
  const response = await fetch(request);
  if (!response.ok) return response;

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return response;

  let html = await response.text();

  if (!html.includes(CLOUDFLARE_TOKEN) && html.includes('</body>')) {
    html = html.replace('</body>', `${CLOUDFLARE_SNIPPET}\n</body>`);
  }

  if (!html.includes('visit-counter.js') && html.includes('</body>')) {
    html = html.replace('</body>', `${VISIT_COUNTER_SNIPPET}\n</body>`);
  }

  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');

  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  if (event.request.mode === 'navigate' && isProductionPage(url)) {
    event.respondWith(withProductionEnhancements(event.request));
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

