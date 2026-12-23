'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { WaGlyph } from './connect';

type Lane = { kind: 'mail' | 'wa'; ready: boolean; off: string; sent: number; failed: number };

/** One animated route: you → envelope / chat bubble → the HR contact. */
function Route({ lane, active, target }: { lane: Lane; active: boolean; target: string }) {
  const mail = lane.kind === 'mail';
  // A short "delivered" burst every time the sent count goes up.
  const [burst, setBurst] = useState(0); const last = useRef(lane.sent);
  useEffect(() => {
    const up = lane.sent > last.current; last.current = lane.sent;
    if (!up) return;
    setBurst((b) => b + 1);
  }, [lane.sent]);
  const state = !lane.ready ? 'off' : active ? 'go' : 'idle';
  const glyph = mail ? <Icon name="mail" size={15} /> : <WaGlyph size={15} />;
  return (
    <div className={`ox-route ${mail ? 'gm' : 'wa'} ${state}`}>
      <div className="ox-node"><span>{glyph}</span><small>{mail ? 'Email' : 'WhatsApp'}</small></div>
      <div className="ox-path">
        <span className="ox-line" />
        {[0, 1, 2].map((i) => <span key={i} className="ox-parcel" style={{ animationDelay: `${i * 0.7}s` }}>{mail ? <Icon name="mail" size={14} /> : <WaGlyph size={14} />}</span>)}
        <span className="ox-say">{!lane.ready ? lane.off : active ? (mail ? 'Email with resume on the way…' : 'WhatsApp message on the way…') : 'Ready'}</span>
        {burst > 0 && <span key={burst} className="ox-burst">{mail ? '✉ Email delivered to Gmail' : '✓✓ WhatsApp sent'}</span>}
      </div>
      <div className="ox-node end">
        <span key={burst} className={burst ? 'hit' : ''}>{mail ? <Icon name="user" size={15} /> : <b>✓✓</b>}</span>
        <small title={target}>{target}</small>
      </div>
      <div className="ox-count"><b>{lane.sent}</b><small>sent</small>{lane.failed > 0 && <em>{lane.failed} failed</em>}</div>
    </div>
  );
}

export function Flight({ live, gmail, waReady, waOn, mailOn }: { live: any; gmail: boolean; waReady: boolean; waOn: boolean; mailOn: boolean }) {
  const recs: any[] = live?.recipients ?? [];
  const sending = live?.status === 'running';
  const next = recs.find((r) => r.status === 'sending') ?? (sending ? recs.find((r) => r.status === 'queued') : null);
  const mails = recs.filter((r) => !r.phoneOnly);
  const useWa = live ? !!live.whatsapp : waOn;
  const useMail = live ? live.email !== false : mailOn;
  const mail: Lane = { kind: 'mail', ready: gmail && useMail, off: !useMail ? 'Not used: WhatsApp only' : 'Gmail is not connected', sent: mails.filter((r) => r.status === 'sent').length, failed: mails.filter((r) => r.status === 'failed').length };
  const wa: Lane = { kind: 'wa', ready: waReady && useWa, off: !waReady ? 'WhatsApp is not connected' : 'Choose WhatsApp or Both', sent: recs.filter((r) => r.waStatus === 'sent').length, failed: recs.filter((r) => r.waStatus === 'failed').length };
  return (
    <section className={`ox-flight ${sending ? 'live' : ''}`} aria-label="Delivery animation">
      <header><h2>Live delivery</h2><span className="ox-live">{sending ? 'Sending now' : live ? live.status : 'Waiting to start'}</span>{live && <span className="ox-camp">{live.name}</span>}</header>
      {/* key: a different campaign starts its counters fresh, without a burst */}
      <Route key={`m${live?.id ?? ''}`} lane={mail} active={sending && !!next && !next.phoneOnly} target={next && !next.phoneOnly ? next.name || next.email : 'HR inbox'} />
      <Route key={`w${live?.id ?? ''}`} lane={wa} active={sending && !!next?.phone} target={next?.phone ? next.name || `+${next.phone}` : 'HR phone'} />
    </section>
  );
}
