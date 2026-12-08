import { supabase } from './supabase';

export const pushApi = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/push-club`;
export function pushSupport() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'unsupported';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !window.matchMedia('(display-mode: standalone)').matches && !navigator.standalone) return 'install';
  return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? 'supported' : 'unsupported';
}
export function serverKey(key) {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4-key.length%4)%4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
export async function pushRegistration() {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  if (reg.active) return reg;
  return Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(new Error('No se pudo preparar el móvil. Vuelve a intentarlo.')), 12000))]);
}
export async function saveSubscription(sub, userId, prefs) {
  const json = sub.toJSON();
  const { error } = await supabase.from('club_push_subscriptions').upsert({ user_id:userId, endpoint:sub.endpoint, p256dh:json.keys.p256dh, auth:json.keys.auth, ...prefs, updated_at:new Date().toISOString() }, { onConflict:'endpoint' });
  if (error) throw new Error('No se han podido guardar los avisos. Inténtalo de nuevo.');
}
export async function disablePush() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return;
  // Remove server ownership while the signed-in session is still available.
  const { error } = await supabase.from('club_push_subscriptions').delete().eq('endpoint', sub.endpoint);
  // Public News uses this browser subscription independently of a member session.
  // Removing the member record stops private delivery without disabling public News.
  if (error) throw new Error('No se han podido desactivar los avisos en este dispositivo.');
}
