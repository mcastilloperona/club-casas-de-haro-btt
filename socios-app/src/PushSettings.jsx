import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { supabase } from './supabase';
import { pushApi, pushSupport, pushRegistration, saveSubscription, disablePush, serverKey } from './push';

export default function PushSettings({ profile, role }) {
  const [support] = useState(pushSupport);
  const [key, setKey] = useState('');
  const [sub, setSub] = useState(null);
  const [prefs, setPrefs] = useState({ rides:true, chat:true, admin:true });
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState(false);
  const load = async () => {
    setBusy(true); setMessage('');
    try {
      setBlocked(Notification.permission === 'denied');
      const response = await fetch(pushApi, { signal:AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('No se pudo conectar con los avisos.');
      const data = await response.json(); setKey(data.publicKey);
      const reg = await pushRegistration();
      const current = await reg.pushManager.getSubscription();
      if (current) {
        const { data: saved, error } = await supabase.from('club_push_subscriptions').select('rides,chat,admin').eq('endpoint', current.endpoint).maybeSingle();
        if (error) throw new Error('No se pudo consultar la configuración de avisos.');
        if (saved) { setSub(current); setPrefs(saved); }
        else { await current.unsubscribe(); setSub(null); }
      } else setSub(null);
    } catch (e) { setMessage(e.message || 'No se pudieron cargar los avisos.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (support === 'supported') load(); else setBusy(false); }, [support, profile.id]);
  const enable = async () => {
    setBusy(true); setMessage(''); let created;
    try {
      // Permission is requested only after this explicit tap, including on iPhone.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { setBlocked(permission === 'denied'); setMessage('No se han activado los avisos. Puedes volver a intentarlo cuando quieras.'); return; }
      const reg = await pushRegistration();
      created = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:serverKey(key) });
      await saveSubscription(created, profile.id, prefs);
      setSub(created); setMessage('Avisos activados en este dispositivo.');
      // Local confirmation is user-requested; it does not send anything to other socios.
      await reg.showNotification('Casas de Haro BTT', { body:'Ya puedes recibir los avisos del club.', icon:'/icon-192.png', tag:'push-enabled', data:{url:'/socios/'} });
    } catch (e) { if (created) { await created.unsubscribe(); setSub(null); } setMessage(e.message || 'No se pudieron activar los avisos.'); }
    finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true); setMessage('');
    try { await disablePush(); setSub(null); setMessage('Avisos desactivados en este dispositivo.'); }
    catch(e) { setMessage(e.message); } finally { setBusy(false); }
  };
  const change = async (field, value) => {
    const next = { ...prefs, [field]:value }; setBusy(true); setMessage('');
    try { if(sub) await saveSubscription(sub, profile.id, next); setPrefs(next); }
    catch(e) { setMessage(e.message); } finally { setBusy(false); }
  };
  return <section className="push-settings" aria-label="Avisos en este dispositivo">
    <p>Los avisos son opcionales y muestran un texto genérico, sin conversaciones ni nombres en la pantalla bloqueada. Para entregarlos guardamos la suscripción de este dispositivo y utilizamos el servicio push de tu navegador. Puedes desactivarlos aquí. <a href="/privacidad.html#avisos">Privacidad de los avisos</a>.</p>
    <div className="push-heading"><Bell size={23} /><div><strong>Avisos en tu móvil</strong><p>{sub ? 'Activados en este dispositivo, también con la app cerrada.' : 'Entérate de las novedades sin tener que abrir la app.'}</p></div></div>
    {support === 'install' ? <p>En iPhone o iPad, añade primero la web a la pantalla de inicio desde el menú Compartir. Abre ese icono y vuelve aquí para activar los avisos.</p> : support === 'unsupported' ? <p>Este navegador no permite notificaciones push. Abre la app en un navegador compatible y actualizado.</p> : <>
      <div className="push-choices">
        {[['rides','Nuevas rutas'],['chat','Mensajes de mis rutas'],...(role === 'admin' ? [['admin','Solicitudes de socios']] : [])].map(([field,label]) => <label key={field}><input type="checkbox" checked={prefs[field]} disabled={busy} onChange={e => change(field,e.target.checked)} />{label}</label>)}
      </div>
      {blocked ? <p>Las notificaciones están bloqueadas. Permítelas en los ajustes de este sitio o de la app y pulsa <button className="text-button" onClick={load} disabled={busy}>Comprobar de nuevo</button>.</p> : <button className={sub ? 'secondary-button' : 'primary-button'} onClick={sub ? disable : enable} disabled={busy || (!sub && !key)}>{busy ? 'Preparando avisos…' : sub ? 'Desactivar en este dispositivo' : 'Activar avisos'}</button>}
      {!key && !busy && <button className="text-button" onClick={load}>Volver a intentar</button>}
    </>}
    {message && <p role="status" className="push-status">{message}</p>}
  </section>;
}
