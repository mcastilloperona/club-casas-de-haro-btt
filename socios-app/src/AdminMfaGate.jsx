import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';

// The database independently requires aal2 for administrator privileges.
// Enrollment only happens after an explicit click (also safe in StrictMode).
export default function AdminMfaGate({ children, onLogout }) {
  const [stage, setStage] = useState('loading');
  const [factors, setFactors] = useState([]);
  const [factorId, setFactorId] = useState('');
  const [enrollment, setEnrollment] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function check() {
    setStage('loading'); setError('');
    try {
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance.error) throw assurance.error;
      if (assurance.data?.currentLevel === 'aal2') { setStage('ready'); return; }
      const result = await supabase.auth.mfa.listFactors();
      if (result.error) throw result.error;
      const verified = (result.data?.totp || []).filter(f => f.status === 'verified');
      if (!verified.length && result.data?.all?.some(f => f.status === 'verified')) {
        throw new Error('Unsupported factor');
      }
      setFactors(verified); setFactorId(verified[0]?.id || '');
      setStage(verified.length ? 'verify' : 'enroll');
    } catch {
      setError('No se ha podido comprobar el doble factor. Reintenta o contacta con el responsable de la web.');
      setStage('error');
    }
  }

  useEffect(() => { check(); }, []);

  async function enroll() {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const list = await supabase.auth.mfa.listFactors();
      if (list.error) throw list.error;
      // Remove only abandoned setups created by this screen, never a verified device.
      for (const f of list.data?.all || []) {
        if (f.factor_type === 'totp' && f.status === 'unverified' && f.friendly_name?.startsWith('Casas de Haro BTT · ')) {
          const removed = await supabase.auth.mfa.unenroll({ factorId: f.id });
          if (removed.error) throw removed.error;
        }
      }
      const result = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Casas de Haro BTT · ${Date.now()}`, issuer: 'Casas de Haro BTT' });
      if (result.error || !result.data?.totp) throw result.error || new Error('No TOTP');
      setFactorId(result.data.id); setEnrollment(result.data.totp); setStage('verify');
    } catch {
      setError('No se ha podido preparar el autenticador. Puedes volver a intentarlo.');
    } finally { submitting.current = false; setBusy(false); }
  }

  async function verify(event) {
    event.preventDefault();
    if (submitting.current || !/^\d{6}$/.test(code) || !factorId) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (result.error) throw result.error;
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance.error || assurance.data?.currentLevel !== 'aal2') throw new Error('MFA required');
      setEnrollment(null); setCode(''); setStage('ready');
    } catch {
      setCode(''); setError('No se ha podido verificar el código. Introduce el código actual de tu aplicación.');
    } finally { submitting.current = false; setBusy(false); }
  }

  if (stage === 'ready') return children;
  return <div className="mfa-page"><main className="mfa-card">
    <img className="mfa-logo" src="/assets/logo-cdh-oficial-2026.png" alt="Club Casas de Haro BTT" />
    <p className="eyebrow">Acceso de administrador</p>
    <h1>Verificación en dos pasos</h1>
    {stage === 'loading' && <p role="status">Comprobando la seguridad de tu sesión…</p>}
    {stage === 'enroll' && <>
      <p>Para entrar como administrador, vincula una aplicación de autenticación en tu móvil, como Microsoft Authenticator o Google Authenticator.</p>
      <button className="primary-button" disabled={busy} onClick={enroll}>{busy ? 'Preparando…' : 'Configurar mi autenticador'}</button>
    </>}
    {stage === 'verify' && <>
      {enrollment ? <>
        <p>Escanea este QR con tu aplicación de autenticación. Si estás usando el mismo móvil, añade la clave manualmente.</p>
        <img className="mfa-qr" src={enrollment.qr_code} alt="Código QR para vincular tu autenticador" />
        <details><summary>Mostrar clave para configuración manual</summary><code className="mfa-secret">{enrollment.secret}</code><p>Guarda esta clave en tu gestor de contraseñas para recuperar el acceso si pierdes el móvil. No la compartas.</p></details>
      </> : <p>Introduce el código de seis cifras de tu aplicación de autenticación.</p>}
      <form className="mfa-form" onSubmit={verify}>
        {factors.length > 1 && <label>Autenticador<select value={factorId} onChange={e => setFactorId(e.target.value)}>{factors.map(f => <option key={f.id} value={f.id}>{f.friendly_name || 'Autenticador'}</option>)}</select></label>}
        <label htmlFor="mfa-code">Código de verificación</label>
        <input id="mfa-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="primary-button" disabled={busy || code.length !== 6}>{busy ? 'Verificando…' : 'Verificar y entrar'}</button>
      </form>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {stage === 'error' && <button className="primary-button" onClick={check}>Reintentar</button>}
    <button className="secondary-button" disabled={busy} onClick={onLogout}>Cerrar sesión</button>
  </main></div>;
}
