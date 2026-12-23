'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Icon, Pill } from '@/components/ui';
import { api, errText } from '@/lib/api';
import { ConfirmModal } from '../confirm';
import '../outreach.css';

type Camp = { id: string; name: string; status: string; email: boolean; whatsapp: boolean; createdAt: string; note: string | null; counts: Record<string, number>; total: number };
type Ask = { icon: string; title: string; message: string; confirmLabel: string; confirmTone: 'primary' | 'danger'; run: () => Promise<unknown> };
const TONES: Record<string, 'ok' | 'warn' | 'bad' | 'gray' | ''> = { running: 'ok', done: 'ok', paused: 'warn', draft: 'gray', cancelled: 'gray' };
const FILTERS = ['all', 'running', 'paused', 'draft', 'done', 'cancelled'];
const via = (c: Camp) => (!c.email ? 'WhatsApp only' : c.whatsapp ? 'Email + WhatsApp' : 'Email');
const s = (n: number) => (n === 1 ? '' : 's');

export default function Campaigns() {
  const [camps, setCamps] = useState<Camp[] | null>(null);
  const [q, setQ] = useState(''); const [filter, setFilter] = useState('all'); const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null); const [people, setPeople] = useState<any[]>([]);
  const [ask, setAsk] = useState<Ask | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');

  const load = useCallback(() => api<Camp[]>('/outreach/campaigns').then(setCamps).catch((e) => setErr(errText(e))), []);
  useEffect(() => { load(); }, [load]);
  const running = !!camps?.some((c) => c.status === 'running');
  useEffect(() => { if (!running) return; const t = setInterval(load, 4000); return () => clearInterval(t); }, [running, load]);

  const shown = (camps ?? []).filter((c) => (filter === 'all' || c.status === filter) && c.name.toLowerCase().includes(q.trim().toLowerCase()));
  // Only rows that are on screen can be deleted in bulk.
  const picked = shown.filter((c) => sel.has(c.id));

  async function run(fn: () => Promise<unknown>, done?: string) {
    setBusy(true); setErr(''); setOk('');
    try { await fn(); if (done) setOk(done); } catch (e) { setErr(errText(e)); }
    await load(); setBusy(false);
  }
  async function view(id: string) {
    if (open === id) { setOpen(null); return; }
    setOpen(id); setPeople([]);
    try { setPeople((await api(`/outreach/campaigns/${id}`)).recipients); } catch (e) { setErr(errText(e)); }
  }
  const post = (id: string, what: string) => api(`/outreach/campaigns/${id}/${what}`, { body: {} });
  const sendAgain = (c: Camp) => setAsk({
    icon: '🔁', title: `Send again to all ${c.total} contact${s(c.total)}?`, confirmLabel: 'Yes, send now', confirmTone: 'primary',
    message: `Everyone in “${c.name}” gets it again by ${via(c)}, even if they were already contacted. Repeat messages can get your number or mailbox blocked.`,
    run: () => post(c.id, 'send-again'),
  });
  const remove = (list: Camp[]) => setAsk({
    icon: '🗑️', title: list.length === 1 ? `Delete “${list[0].name}”?` : `Delete ${list.length} campaigns?`, confirmLabel: 'Yes, delete', confirmTone: 'danger',
    message: 'It is removed from your lists and anything still waiting will not be sent. This cannot be undone. Messages already sent stay sent.',
    run: async () => { for (const c of list) await api(`/outreach/campaigns/${c.id}`, { method: 'DELETE' }); setSel(new Set()); },
  });

  return (
    <div className="oc">
      <div className="oc-bar">
        <h1>Campaigns</h1><span className="faint">{camps?.length ?? 0} total</span><span className="sp" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" aria-label="Search campaigns" />
        <Link href="/outreach" className="btn sm primary"><Icon name="plus" size={13} />New campaign</Link>
      </div>
      <div className="oc-bar">
        <div className="oc-tabs">{FILTERS.map((f) => <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}</div>
        <span className="sp" />
        {shown.length > 0 && <button type="button" className="btn sm" onClick={() => setSel(picked.length === shown.length ? new Set() : new Set(shown.map((c) => c.id)))}>{picked.length === shown.length ? 'Clear selection' : 'Select all'}</button>}
        {picked.length > 0 && <button type="button" className="btn sm oc-del" disabled={busy} onClick={() => remove(picked)}>Delete selected ({picked.length})</button>}
      </div>
      {err && <div className="msg err" role="alert">{err}</div>}{ok && <div className="msg ok" role="status">{ok}</div>}
      {!camps ? <div className="empty">Loading…</div> : shown.length === 0 ? <div className="empty">No campaigns here.</div> : shown.map((c) => {
        const done = c.counts.sent + c.counts.failed + c.counts.skipped; const pct = c.total ? Math.round((done / c.total) * 100) : 0;
        return (
          <article key={c.id} className="card oc-item">
            <div className="oc-row">
              <input type="checkbox" aria-label={`Select ${c.name}`} checked={sel.has(c.id)} onChange={() => setSel((old) => { const x = new Set(old); if (x.has(c.id)) x.delete(c.id); else x.add(c.id); return x; })} />
              <div className="oc-name"><b title={c.name}>{c.name}</b><small>{new Date(c.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {via(c)}</small></div>
              <div className="oc-num">
                <span className="ou-prog"><i style={{ width: `${pct}%` }} /></span>
                <span><Pill tone={TONES[c.status] ?? ''}>{c.status}</Pill> {c.counts.sent}/{c.total} sent{c.counts.failed ? ` · ${c.counts.failed} failed` : ''}{c.counts.skipped ? ` · ${c.counts.skipped} skipped` : ''}</span>
              </div>
              <div className="oc-act">
                <button type="button" className="btn sm" onClick={() => view(c.id)} aria-expanded={open === c.id}>{open === c.id ? 'Hide' : 'Contacts'}</button>
                <Link className="btn sm" href={`/outreach?c=${c.id}`}>Live</Link>
                {c.status === 'running' && <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => post(c.id, 'pause'))}>Pause</button>}
                {(c.status === 'paused' || c.status === 'draft') && <button type="button" className="btn sm primary" disabled={busy} onClick={() => run(() => post(c.id, 'start'), 'Sending started.')}>{c.status === 'draft' ? 'Start' : 'Resume'}</button>}
                {c.status !== 'running' && <button type="button" className="btn sm" disabled={busy} onClick={() => sendAgain(c)}>Send again</button>}
                <button type="button" className="btn sm oc-del" disabled={busy} onClick={() => remove([c])}>Delete</button>
              </div>
            </div>
            {c.note && <div className="msg warn" style={{ margin: 0 }}>{c.note}</div>}
            {open === c.id && <div className="oc-people">{people.length === 0 ? <div>Loading…</div> : people.map((r, i) => (
              <div key={i}><span>{r.name ? <b>{r.name} </b> : null}{r.email}</span><span>{r.status}</span><small>{r.error ?? r.waError ?? (r.waStatus === 'sent' ? 'WhatsApp accepted' : '')}</small></div>
            ))}</div>}
          </article>
        );
      })}
      {ask && <ConfirmModal icon={ask.icon} title={ask.title} message={ask.message} confirmLabel={ask.confirmLabel} confirmTone={ask.confirmTone}
        onCancel={() => setAsk(null)} onConfirm={() => { const a = ask; setAsk(null); run(a.run, 'Done.'); }} />}
    </div>
  );
}
