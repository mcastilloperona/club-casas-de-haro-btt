import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = text => `'sha256-${createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('base64')}'`;

export function applySecurityPolicy(html) {
  // Hash existing inline scripts; arbitrary inline scripts/handlers and eval stay blocked.
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attrs, body]) => !/\bsrc\s*=/i.test(attrs) && body.trim())
    .map(([, , body]) => hash(body));
  const policy = [
    "default-src 'self'",
    `script-src 'self' https://static.cloudflareinsights.com ${[...new Set(hashes)].join(' ')}`.trim(),
    "script-src-attr 'none'",
    // Leaflet, React and the existing layouts set inline styles.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' https://fonts.gstatic.com",
    "connect-src 'self' https://tjdtbsroqpbpkyysqjuv.supabase.co wss://tjdtbsroqpbpkyysqjuv.supabase.co https://api.open-meteo.com https://geocoding-api.open-meteo.com https://photon.komoot.io https://api.rainviewer.com https://*.rainviewer.com https://cloudflareinsights.com https://*.cloudflareinsights.com https://casas-de-haro-visitas.castillo-perona.workers.dev",
    "frame-src https://www.google.com",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    'upgrade-insecure-requests',
  ].join('; ');
  const clean = html.replace(/<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>\s*/gi, '')
    .replace(/<meta\b[^>]*name=["']referrer["'][^>]*>\s*/gi, '');
  return clean.replace(/(<meta\b[^>]*charset\s*=[^>]+>)\s*/i, `$1\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n<meta name="referrer" content="strict-origin-when-cross-origin">\n`);
}

export const securityFiles = () => [
  ...readdirSync(root).filter(name => name.endsWith('.html')),
  'salir/index.html', 'gestion-master/index.html', 'socios/index.html',
];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  for (const name of securityFiles()) {
    const path = resolve(root, name), original = readFileSync(path, 'utf8');
    const secured = applySecurityPolicy(original);
    if (check && secured !== original) throw new Error(`Política sin actualizar: ${name}. Ejecuta node tools/build-security.mjs`);
    if (!check) writeFileSync(path, secured);
  }
  console.log(`Políticas de seguridad ${check ? 'verificadas' : 'actualizadas'} en ${securityFiles().length} páginas.`);
}
