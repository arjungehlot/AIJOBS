'use client';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/ui';
import { api, errText } from '@/lib/api';

type Link = { state: 'disconnected' | 'connecting' | 'qr' | 'connected'; qr: string | null; phone: string | null; name: string | null; error: string | null };

export function WaGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.4z" />
      <path d="M9 8.5c0 3.6 2.9 6.5 6.5 6.5l1-1.6-2.2-1-1 1a5 5 0 0 1-2.7-2.7l1-1-1-2.2z" />
    </svg>
  );
}

/** QR popup: asks the server for a session, then polls until the phone has scanned the code. */
function QrModal({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const [link, setLink] = useState<Link | null>(null); const [err, setErr] = useState('');
  const start = useCallback(() => {
    setErr(''); setLink(null);
    api<Link>('/whatsapp/connect', { method: 'POST', body: {} }).then(setLink).catch((e) => setErr(errText(e)));
  }, []);
  useEffect(() => { start(); }, [start]);
  const state = link?.state;
  useEffect(() => {
    if (!state || state === 'connected' || state === 'disconnected') return;
    const t = setInterval(() => { api<Link>('/whatsapp/link').then(setLink).catch(() => undefined); }, 2000);
    return () => clearInterval(t);
  }, [state]);
  useEffect(() => { if (state === 'connected') onChange(); }, [state, onChange]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const problem = err || (state === 'disconnected' ? link?.error ?? 'Not connected.' : '');
  return (
    <div className="ox-modal" role="dialog" aria-modal="true" aria-label="Connect WhatsApp" onClick={onClose}>
      <div className="ox-qr" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="ox-x" onClick={onClose} aria-label="Close">✕</button>
        <div className="ox-qr-steps">
          <span className="ox-ic wa"><WaGlyph size={22} /></span>
          <h3>Connect your WhatsApp</h3>
          <ol>
            <li>Open WhatsApp on your phone</li>
            <li>Tap <b>Menu ⋮</b> or <b>Settings</b></li>
            <li>Tap <b>Linked devices</b>, then <b>Link a device</b></li>
            <li>Point the camera at this code</li>
          </ol>
          <small>This uses an unofficial WhatsApp connection. Bulk messaging can get a number blocked, so send slowly.</small>
        </div>
        <div className="ox-qr-box" aria-live="polite">
          {state === 'connected' ? (
            <div className="ox-done"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" /><path d="M15 27l8 8 15-17" /></svg><b>Connected</b><small>{link?.phone}</small><button type="button" className="btn primary sm" onClick={onClose}>Done</button></div>
          ) : problem ? (
            <div className="ox-done"><span className="ox-warn-ic">!</span><small>{problem}</small><button type="button" className="btn primary sm" onClick={start}>Generate new QR</button></div>
          ) : link?.qr ? (
            <><div className="ox-qr-img"><img src={link.qr} alt="WhatsApp linking QR code" /><i /></div><small>Waiting for scan… the code refreshes on its own</small></>
          ) : (
            <div className="ox-done"><span className="ox-spin" /><small>Generating QR code…</small></div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The two cards at the top: is Gmail connected, is WhatsApp connected, and how to fix it. */
export function Connections({ lim, onChange }: { lim: any; onChange: () => void }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const gm = !!lim?.gmailConnected; const w = lim?.whatsapp;
  const own = w?.mode === 'qr' && !!w?.connected; const linked = !!w?.linked;
  const server = !!w && !linked && !!w.serverSetup;
  const waTone = !lim ? 'wait' : own ? 'on' : linked ? 'warn' : server ? 'warn' : 'off';
  const close = useCallback(() => { setOpen(false); onChange(); }, [onChange]);
  // While a linked number is reconnecting, keep checking.
  useEffect(() => { if (!linked || own) return; const t = setInterval(onChange, 4000); return () => clearInterval(t); }, [linked, own, onChange]);

  async function gmailConnect() {
    setErr('');
    try { const r = await api<{ url: string }>('/integrations/gmail/connect'); window.location.href = r.url; }
    catch { window.location.href = '/settings/email'; }
  }
  async function disconnect() {
    setBusy(true); setErr('');
    try { await api('/whatsapp/logout', { method: 'POST', body: {} }); onChange(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  return (
    <div className="ox-conns">
      <article className={`ox-conn gm ${!lim ? 'wait' : gm ? 'on' : 'off'}`}>
        <span className="ox-ic gm"><Icon name="mail" size={22} /></span>
        <div className="ox-conn-t">
          <h3>Email (Gmail)<span className="ox-badge"><i />{!lim ? 'Checking' : gm ? 'Connected' : 'Not connected'}</span></h3>
          <p>{gm ? 'Emails go from your own Gmail address with your resume.' : 'Connect Gmail to send emails from your own address.'}</p>
        </div>
        {lim && (gm ? <a className="btn sm" href="/settings/email">Manage</a> : <button type="button" className="btn sm primary" onClick={gmailConnect}>Connect Gmail</button>)}
      </article>
      <article className={`ox-conn wa ${waTone}`}>
        <span className="ox-ic wa"><WaGlyph size={22} /></span>
        <div className="ox-conn-t">
          <h3>WhatsApp<span className="ox-badge"><i />{!lim ? 'Checking' : own ? 'Connected' : linked ? 'Reconnecting' : server ? 'Server gateway' : 'Not connected'}</span></h3>
          <p>{err || (own ? `Your number ${w.phone ?? ''} is linked.` : linked ? 'Trying to reconnect your number…' : server ? `Sending uses the gateway${w.phone ? ` ${w.phone}` : ''}. Scan a QR to use your own number.` : w?.qrSupported === false ? 'QR linking needs an always-running server.' : 'Scan a QR code to link your number.')}</p>
        </div>
        {lim && (linked
          ? <button type="button" className="btn sm" onClick={disconnect} disabled={busy}>{busy ? 'Please wait…' : 'Disconnect'}</button>
          : w?.qrSupported !== false && <button type="button" className="btn sm ox-wa-btn" onClick={() => setOpen(true)}>Connect with QR</button>)}
      </article>
      {open && <QrModal onClose={close} onChange={onChange} />}
    </div>
  );
}
