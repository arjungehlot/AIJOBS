'use client';
import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { api, apiBlob, errText } from '@/lib/api';

type Folder = 'inbox' | 'sent' | 'all';
const COLORS = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#8B5CF6', '#F43F5E', '#64748B'];
const color = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (s: string) => (s.replace(/[<@].*$/, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('') || '?').toUpperCase();
const when = (d: string) => { const x = new Date(d), n = new Date(); return x.toDateString() === n.toDateString() ? x.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : x.toLocaleDateString([], { day: 'numeric', month: 'short' }); };
const ago = (d: string) => { const n = Math.floor((Date.now() - new Date(d).getTime()) / 86400000); return n < 1 ? 'today' : `${n}d`; };
// Hides the quoted earlier conversation by default. Purely cosmetic: the full text is one click away.
const split = (b: string) => { const i = b.search(/^(On .{5,120} wrote:|-{2,}\s*Original Message|>.*)$/m); return i > 40 ? [b.slice(0, i).trimEnd(), b.slice(i)] : [b, '']; };
const dec = (t: string) => (t ?? '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[n]);
// Display-only cleanup: shortens <long tracking links> to their host and squeezes blank-line runs.
const tidy = (t: string) => dec(t).replace(/<(https?:\/\/([^\/>\s]+)[^>]*)>/g, (_, _u, h) => `[${h}]`).replace(/(https?:\/\/[^\s/]+)[^\s]{60,}/g, '$1/…').replace(/\n[ \t]*(\n[ \t]*){2,}/g, '\n\n').trim();
const recip = (to: string) => to.replace(/<.*?>/g, '').replace(/"/g, '').trim() || to;

const CLOSER = /^(best regards|kind regards|warm regards|regards|best|thanks|thank you|sincerely|yours (sincerely|faithfully)|cheers)[,.!]?$/i;
const URL_RE = /(https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?])/g;
const linkify = (t: string) => t.split(URL_RE).map((x, i) => i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer">{x.replace(/^https?:\/\/(www\.)?/, '')}</a> : x);

const BULLET = /^\s*(?:[-•*·▪●]|\d{1,2}[.)])\s+(\S.*)$/;
const KV = /^\s*([A-Za-z][A-Za-z0-9 /&+().,'-]{1,38}?)\s*:\s+(\S.*)$/;
type Blk = { t: 'p'; x: string } | { t: 'ul'; x: string[] } | { t: 'kv'; x: [string, string][] }
  | { t: 'steps'; x: [string, string][] } | { t: 'cta'; x: string } | { t: 'sign'; x: string } | { t: 'foot'; x: string };

const FOOT_RE = /\b(unsubscribe|view (?:this )?(?:email )?in (?:your )?browser|manage (?:your )?(?:preferences|subscription)|privacy policy)\b/i;
/**
 * Newsletters often arrive as ONE flat line: "● " bullets, "01 / 02 / 03" steps and a call-to-action, all separated only by runs of spaces.
 * When the text looks like that, rebuild it as lead paragraph, bullets, numbered steps, button, sign-off and footer. Display only.
 */
function fromFlat(text: string): Blk[] | null {
  const t = text.trim();
  if (t.split('\n').filter((l) => l.trim()).length > 3 || !(/\S {3,}\S/.test(t) || /[●▪◆]/.test(t))) return null;
  let s = t.replace(/\s*\n\s*/g, '   ')
    .replace(/\s*[●▪◆]\s*/g, '\n- ')
    .replace(/(?<=[.!?:])\s{2,}/g, '\n')
    .replace(/\s{2,}/g, '\n');
  // A bullet that swallowed the next sentence: keep the first sentence as the bullet, the rest becomes a paragraph.
  s = s.split('\n').map((l) => { const m = l.length > 100 && l.startsWith('- ') ? l.match(/^(- [^.?!]{8,90}[.?!])\s+(\S.*)$/) : null; return m ? `${m[1]}\n${m[2]}` : l; }).join('\n');
  const out: Blk[] = []; let ul: string[] | null = null; let st: [string, string][] | null = null; let foot: string[] | null = null;
  const close = () => { if (ul) out.push({ t: 'ul', x: ul }); if (st) out.push({ t: 'steps', x: st }); ul = null; st = null; };
  for (const l of s.split('\n').map((x) => x.trim()).filter(Boolean)) {
    let m: RegExpMatchArray | null;
    if (foot) { foot.push(l); continue; }
    if ((m = l.match(/^- (\S.*)$/))) { if (!ul) { close(); ul = []; } ul.push(m[1]); continue; }
    if ((m = l.match(/^(\d{2})[.)]?\s+(\S.*)$/))) { if (!st) { close(); st = []; } st.push([m[1], m[2]]); continue; }
    close();
    if (/^.{2,40}?\s*[→»›]$/.test(l)) { out.push({ t: 'cta', x: l }); continue; }
    if ((m = l.match(new RegExp(`^(.*?)\\s*${FOOT_RE.source}(.*)$`, 'i')))) { if (m[1].trim()) out.push({ t: 'sign', x: m[1].trim() }); foot = [`${m[2]}${m[3]}`.trim()]; continue; }
    out.push({ t: 'p', x: l });
  }
  close();
  if (foot) out.push({ t: 'foot', x: foot.filter(Boolean).join('  ·  ') });
  return out.length >= 3 ? out : null;
}

/** Turns plain text into paragraphs, bullet lists and "Label: value" tables. Display only: nothing is rewritten. */
function toBlocks(text: string): Blk[] {
  const flat = fromFlat(text); if (flat) return flat;
  // Another flattened-list shape: "item -" lines separated by lone "-" lines. Drop the dash noise and treat the short lines as bullets.
  if ((text.match(/^[ \t]*[-–•][ \t]*$/gm) ?? []).length >= 2) {
    const ls = text.split('\n').filter((l) => l.trim() && !/^[ \t]*[-–•][ \t]*$/.test(l)).map((l) => l.replace(/\s+[-–]\s*$/, '').trim());
    const short = (l: string) => l.length <= 60 && !/[.!?:]$/.test(l);
    text = ls.map((l, i) => (i > 0 && short(l) && (short(ls[i - 1]) || short(ls[i + 1] ?? '') || i === 1) ? `- ${l}` : l)).join('\n');
  }
  // Some senders flatten an HTML list into "intro - - item - - item": split it back into bullet lines.
  if ((text.match(/[ \t]+-[ \t]+-[ \t]+/g) ?? []).length >= 2) text = text.replace(/[ \t]+-[ \t]+-[ \t]+/g, '\n- ').replace(/[ \t]+-[ \t]*$/, '');
  const out: Blk[] = [];
  for (const para of text.split(/\n{2,}/)) {
    const lines = para.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
    let buf: string[] = []; let ul: string[] | null = null; let kv: [string, string][] | null = null;
    const flush = () => {
      if (buf.length) out.push({ t: 'p', x: buf.reduce((acc, l, i) => (i === 0 ? l : acc + (buf[i - 1].length >= 62 ? ' ' : '\n') + l), '') });
      if (ul) out.push({ t: 'ul', x: ul }); if (kv) out.push({ t: 'kv', x: kv }); buf = []; ul = null; kv = null;
    };
    lines.forEach((l, i) => {
      const bm = l.match(BULLET); const km = !bm && l.length < 90 ? l.match(KV) : null;
      const nextIsKv = !!(lines[i + 1] && lines[i + 1].length < 90 && KV.test(lines[i + 1]));
      if (bm) { if (!ul) { flush(); ul = []; } ul.push(bm[1]); }
      else if (km && (kv || nextIsKv)) { if (!kv) { flush(); kv = []; } kv.push([km[1], km[2]]); }
      else { if (ul || kv) flush(); buf.push(l); }
    });
    flush();
  }
  return out;
}

function MailBody({ text }: { text: string }) {
  const lines = text.split('\n');
  const ci = lines.findIndex((l, i) => CLOSER.test(l.trim()) && lines.length - i <= 14 && i > 0);
  const main = (ci > 0 ? lines.slice(0, ci) : lines).join('\n').trim();
  const sig = ci > 0 ? lines.slice(ci).map((l) => l.trim()).filter(Boolean) : [];
  return (
    <div className="mbody">
      {toBlocks(main).map((b, i) => b.t === 'ul' ? <ul key={i} className={b.x.length >= 4 && b.x.every((x) => x.length <= 42) ? 'mgrid' : undefined}>{b.x.map((x, j) => <li key={j}>{linkify(x)}</li>)}</ul>
        : b.t === 'steps' ? <ol key={i} className="msteps">{b.x.map(([n, x], j) => <li key={j}><b>{n}</b><span>{linkify(x)}</span></li>)}</ol>
        : b.t === 'cta' ? <div key={i} className="mcta"><span>{b.x}</span></div>
        : b.t === 'sign' ? <div key={i} className="msign">{b.x}</div>
        : b.t === 'foot' ? <div key={i} className="mfoot">{b.x}</div>
        : b.t === 'kv' ? <dl key={i} className="mkv">{b.x.map(([k, v], j) => <div key={j}><dt>{k}</dt><dd>{linkify(v)}</dd></div>)}</dl>
        : <p key={i}>{linkify(b.x.replace(/ {2,}/g, ' '))}</p>)}
      {sig.length > 0 && <div className="msig">{sig.map((l, i) => <div key={i} className={i === 0 ? 'cl' : i === 1 ? 'nm' : ''}>{linkify(l)}</div>)}</div>}
    </div>
  );
}

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : n ? `${n} B` : '');
const kind = (a: { filename: string; mime: string }) => /pdf/i.test(a.mime) ? ['PDF', 'pdf'] : /word|msword|officedocument\.wordprocessing/i.test(a.mime) || /\.docx?$/i.test(a.filename) ? ['DOC', 'doc'] : /^image\//.test(a.mime) ? ['IMG', 'img'] : /sheet|excel|csv/i.test(a.mime) ? ['XLS', 'xls'] : ['FILE', 'file'];
const VIEWABLE = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain'];

export default function Mailbox() {
  const [fileBusy, setFileBusy] = useState('');
  async function openFile(m: any, a: any, mode: 'view' | 'download') {
    const key = `${m.id}:${a.id}:${mode}`; setFileBusy(key);
    try {
      const blob = await apiBlob(`/integrations/gmail/messages/${m.id}/attachments/${a.id}${mode === 'download' ? '?download=1' : ''}`);
      const url = URL.createObjectURL(blob);
      if (mode === 'view') { window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60_000); }
      else { const l = document.createElement('a'); l.href = url; l.download = a.filename; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    } catch (x) { setErr(errText(x)); } finally { setFileBusy(''); }
  }
  const [st, setSt] = useState<any>(null);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [q, setQ] = useState(''); const [applied, setApplied] = useState('');
  const [items, setItems] = useState<any[] | null>(null); const [next, setNext] = useState<string | null>(null);
  const [track, setTrack] = useState<Record<string, any>>({});
  const [sel, setSel] = useState<any>(null); const [thread, setThread] = useState<any>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({}); const [quoted, setQuoted] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const [compose, setCompose] = useState<{ to: string; subject: string; body: string } | null>(null);
  const [reply, setReply] = useState(''); const [replying, setReplying] = useState(false);
  const [ai, setAi] = useState<any>(null); const [aiBusy, setAiBusy] = useState(false); const [tone, setTone] = useState('professional'); const [aiNote, setAiNote] = useState('');
  const seq = useRef(0);

  useEffect(() => { api('/integrations/gmail/status').then(setSt).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && setCompose(null); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);

  async function load(more = false) {
    const my = ++seq.current; setErr('');
    try {
      const qs = new URLSearchParams({ folder, ...(applied && { q: applied }), ...(more && next ? { pageToken: next } : {}) });
      const r = await api(`/integrations/gmail/messages?${qs}`);
      if (my !== seq.current) return;
      setItems(more ? [...(items ?? []), ...r.items] : r.items); setNext(r.nextPageToken);
      if (folder === 'sent' && r.items.length) {
        const ids = [...new Set(r.items.map((m: any) => m.threadId))].slice(0, 20);
        api('/integrations/gmail/tracking', { body: { threadIds: ids } }).then((t) => my === seq.current && setTrack((o) => ({ ...o, ...t }))).catch(() => undefined);
      }
    } catch (e) { if (my === seq.current) { setErr(errText(e)); setItems([]); } }
  }
  useEffect(() => { if (st?.connected) { setItems(null); setSel(null); setThread(null); load(); } }, [st?.connected, folder, applied]);

  async function openMsg(m: any) {
    setSel(m); setThread(null); setReply(''); setReplying(false); setQuoted({}); setAi(null); setAiNote('');
    try {
      const t = await api(`/integrations/gmail/threads/${m.threadId}`);
      setThread(t); setOpen({ [t.messages[t.messages.length - 1].id]: true }); // newest expanded, older collapsed
    } catch (e) { setErr(errText(e)); }
  }
  async function send(e: FormEvent) {
    e.preventDefault(); if (!compose) return; setBusy(true); setErr(''); setOk('');
    try { await api('/integrations/gmail/send', { body: compose }); setCompose(null); setOk('Sent from your Gmail.'); if (folder === 'sent') load(); }
    catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  }
  /** Asks the AI to read the conversation and propose a reply. Nothing is sent; the text lands in the box to edit. */
  async function aiReply(t = tone) {
    if (!thread) return; setAiBusy(true); setErr(''); setOk(''); setReplying(true);
    try {
      const r = await api('/outreach/reply-suggest', { body: { threadId: thread.threadId, tone: t, ...(aiNote.trim() ? { instruction: aiNote.trim() } : {}) } });
      setAi(r); if (r.body) setReply(r.body);
    } catch (x) { setErr(errText(x)); } finally { setAiBusy(false); }
  }
  async function sendReply() {
    if (!thread || !reply.trim()) return; setBusy(true); setErr(''); setOk('');
    const last = [...thread.messages].reverse().find((m: any) => !m.mine) ?? thread.messages[thread.messages.length - 1];
    const to = last.mine ? last.to.match(/[^\s<>,"]+@[^\s<>,"]+/)?.[0] ?? '' : last.from.email;
    const subject = /^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`;
    try { await api('/integrations/gmail/send', { body: { to, subject, body: reply, threadId: thread.threadId } }); setReply(''); setReplying(false); setOk('Reply sent.'); await openMsg(sel); }
    catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  }
  async function toInbox(m: any) {
    setErr(''); setOk('');
    try { await api('/inbox', { body: { fromEmail: m.from.email, subject: m.subject, body: m.body, receivedAt: m.date } }); setOk('Added to Reply Inbox. Nothing was changed automatically.'); } catch (x) { setErr(errText(x)); }
  }

  if (!st) return <div className="card muted">{err || 'Loading'}</div>;
  if (!st.connected) return (
    <div className="card empty" style={{ padding: 40 }}><Icon name="mail" size={28} /><p>Connect your Gmail account to see your mail here.</p><Link href="/settings/email" className="btn primary">Go to Email Setup</Link></div>
  );
  const live = st.mailMode === 'gmail';
  const tr = sel && track[sel.threadId];

  return (
    <div className="mailpage">
      <div className="mailbar">
        <h1>Mailbox</h1>
        <span className="pill gray">{st.email}</span>
        <span className={`pill ${live ? 'ok' : 'warn'}`} title={live ? 'Messages you send go out for real' : 'Reading works. Set MAIL_PROVIDER=gmail to send'}>{live ? 'Live sending' : 'Read-only mode'}</span>
        <span style={{ flex: 1 }} />
        {err && <span className="msg err" role="alert" style={{ padding: '4px 10px' }}>{err}</span>}{ok && <span className="msg ok" style={{ padding: '4px 10px' }}>{ok}</span>}
        <button className="btn primary" onClick={() => setCompose({ to: '', subject: '', body: '' })}><Icon name="plus" size={13} />Compose</button>
      </div>

      <div className="mail">
        <section className="mpanel">
          <div className="mhead">
            <div className="seg" role="tablist" style={{ display: 'flex' }}>
              {(['inbox', 'sent', 'all'] as Folder[]).map((f) => <button key={f} role="tab" aria-selected={folder === f} onClick={() => setFolder(f)}>{f === 'all' ? 'All mail' : f[0].toUpperCase() + f.slice(1)}</button>)}
            </div>
            <form className="msearch" onSubmit={(e) => { e.preventDefault(); setApplied(q); }}>
              <input aria-label="Search mail" placeholder="Search (from:, subject:, is:unread)" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="btn" aria-label="Search"><Icon name="search" size={13} /></button>
              <button type="button" className="btn" aria-label="Refresh" title="Refresh" onClick={() => { setItems(null); load(); }}>↻</button>
            </form>
          </div>
          <div className="mscroll">
            {!items ? <div className="muted" style={{ padding: 14 }}>Loading your mail…</div> : items.length === 0 ? <div className="empty">No messages here.</div> : items.map((m) => {
              const mine = folder === 'sent' || m.sent; const name = mine ? recip(m.to) : m.from.name; const t = track[m.threadId];
              return (
                <button key={m.id} className={`mrow ${m.unread ? 'unread' : ''}`} aria-current={sel?.id === m.id} onClick={() => openMsg(m)}>
                  <span className="av" style={{ background: color(name) }} aria-hidden="true">{initials(name)}</span>
                  <span className="mb">
                    <span className="top"><span className="who">{mine ? `To ${name}` : name}</span><span className="when">{when(m.date)}</span></span>
                    <span className="ln"><span className="sub">{dec(m.subject)}</span><span className="snip"> — {dec(m.snippet)}</span></span>
                    {folder === 'sent' && t && (t.replied ? <span className="chip ok">✓ Replied{t.replies > 1 ? ` · ${t.replies}` : ''}</span> : <span className="chip wait">Awaiting reply · {ago(m.date)}</span>)}
                  </span>
                </button>);
            })}
            {next && <div style={{ padding: 8, textAlign: 'center' }}><button className="btn sm" onClick={() => load(true)}>Load more</button></div>}
          </div>
        </section>

        <section className="mpanel">
          {!sel ? <div className="empty" style={{ margin: 'auto' }}><Icon name="mail" size={26} /><p>Select a message to read it.</p></div> : !thread ? <div className="muted" style={{ padding: 16 }}>Loading conversation…</div> : (
            <>
              <div className="mrhead">
                <h2 title={dec(thread.messages[0]?.subject)}>{dec(thread.messages[0]?.subject)}</h2>
                <span className="faint">{thread.messages.length} msg{thread.messages.length > 1 ? 's' : ''}</span>
                {tr && (tr.replied ? <span className="chip ok" style={{ margin: 0 }}>✓ Replied</span> : <span className="chip wait" style={{ margin: 0 }}>Awaiting reply</span>)}
              </div>
              <div className="mscroll mthread">
                {thread.messages.map((m: any) => {
                  const isOpen = !!open[m.id]; const [fresh, old] = split(m.body); const showAll = quoted[m.id];
                  return (
                    <article key={m.id} className={`mmsg ${m.mine ? 'mine' : 'in'}`} style={{ ['--rc' as any]: m.mine ? '#6366F1' : color(m.from.name) }}>
                      <div className="mh" onClick={() => setOpen({ ...open, [m.id]: !isOpen })} role="button" tabIndex={0} aria-expanded={isOpen} onKeyDown={(e) => e.key === 'Enter' && setOpen({ ...open, [m.id]: !isOpen })}>
                        <span className="av" style={{ background: m.mine ? '#64748B' : color(m.from.name) }} aria-hidden="true">{m.mine ? 'ME' : initials(m.from.name)}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}><b style={{ fontSize: 12.5 }}>{m.mine ? 'You' : m.from.name}</b><em className="mdir">{m.mine ? 'Sent' : 'Received'}</em><span className="faint" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{isOpen ? `to ${recip(m.to)}` : tidy(m.body).replace(/\s+/g, ' ').slice(0, 90)}</span><span className="faint">{new Date(m.date).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
                        </div>
                      </div>
                      {isOpen && (<>
                        <MailBody text={tidy(showAll ? m.body : fresh)} />
                        {old && <div className="acts"><button className="btn sm" onClick={() => setQuoted({ ...quoted, [m.id]: !showAll })}>{showAll ? 'Hide quoted text' : '⋯ Show quoted text'}</button></div>}
                        {m.attachments.length > 0 && (
                          <div className="matts">
                            <div className="mah">📎 {m.attachments.length} attachment{m.attachments.length > 1 ? 's' : ''}</div>
                            {m.attachments.map((a: any) => { const [lab, cls] = kind(a); const canView = VIEWABLE.includes(a.mime); return (
                              <div key={a.id} className="matt">
                                <span className={`ft ${cls}`}>{lab}</span>
                                <span className="fn"><b title={a.filename}>{a.filename}</b><small>{kb(a.size)}</small></span>
                                {canView && <button className="btn sm" disabled={!!fileBusy} onClick={() => openFile(m, a, 'view')}>{fileBusy === `${m.id}:${a.id}:view` ? '…' : '👁 View'}</button>}
                                <button className="btn sm" disabled={!!fileBusy} onClick={() => openFile(m, a, 'download')}>{fileBusy === `${m.id}:${a.id}:download` ? '…' : '⬇ Download'}</button>
                              </div>); })}
                          </div>)}
                        {!m.mine && <div className="acts"><button className="btn sm" onClick={() => toInbox(m)}>Analyze in Reply Inbox</button></div>}
                      </>)}
                    </article>);
                })}
              </div>
              <div className="mreplybar">
                {ai && (
                  <div className={`aibox ${ai.suspicious ? 'warn' : ''}`}>
                    <div className="aih"><span className="chip" style={{ margin: 0 }}>{ai.suspicious ? '⚠ Suspicious' : ({ interview: 'Interview', screening: 'Screening', info_request: 'Info request', offer: 'Offer', rejection: 'Rejection', follow_up: 'Follow-up', recruiter_outreach: 'Opportunity', newsletter: 'Automated', other: 'Message' } as any)[ai.kind] || 'Message'}</span><b>AI analysis</b><button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setAi(null)} aria-label="Hide analysis">✕</button></div>
                    {ai.summary && <p><b>What they want:</b> {ai.summary}</p>}
                    {ai.advice && <p><b>Suggested action:</b> {ai.advice}</p>}
                    {!ai.replyRecommended && !ai.body && <p className="faint">No reply is recommended for this message.</p>}
                  </div>)}
                {!replying ? (
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn" style={{ flex: 1, justifyContent: 'flex-start', color: 'var(--muted)' }} onClick={() => setReplying(true)}>↩ Reply to this conversation…</button>
                    <button className="btn primary" disabled={aiBusy} onClick={() => aiReply()}>{aiBusy ? 'Reading…' : '✨ AI reply'}</button>
                  </div>) : (<>
                  <textarea aria-label="Reply" autoFocus rows={5} placeholder={aiBusy ? 'AI is reading the conversation…' : 'Write a reply…'} value={reply} onChange={(e) => setReply(e.target.value)} />
                  <div className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn primary" disabled={busy || !reply.trim()} onClick={sendReply}><Icon name="send" size={13} />{busy ? 'Sending…' : 'Send reply'}</button>
                    <button className="btn" onClick={() => { setReplying(false); setReply(''); setAi(null); }}>Discard</button>
                    <span className="aibar">
                      <select aria-label="Tone" value={tone} onChange={(e) => setTone(e.target.value)}><option value="professional">Professional</option><option value="concise">Short</option><option value="friendly">Friendly</option><option value="enthusiastic">Enthusiastic</option></select>
                      <input aria-label="Extra instruction" placeholder="Optional: e.g. ask for JD, confirm Friday 4pm" value={aiNote} maxLength={300} onChange={(e) => setAiNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && aiReply()} />
                      <button className="btn" disabled={aiBusy} onClick={() => aiReply()}>{aiBusy ? 'Writing…' : reply.trim() ? '✨ Rewrite' : '✨ AI reply'}</button>
                    </span>
                    <span className="faint" style={{ flexBasis: '100%' }}>AI drafts only. Check it, then press Send. Nothing is sent automatically.</span>
                  </div></>)}
              </div>
            </>)}
        </section>
      </div>

      {compose && (<>
        <div className="drawer-bg" onClick={() => setCompose(null)} aria-hidden="true" />
        <form className="drawer" onSubmit={send} role="dialog" aria-modal="true" aria-label="New message">
          <div className="dh"><span className="av" style={{ background: 'var(--primary)' }} aria-hidden="true"><Icon name="send" size={13} /></span><h2>New message</h2><button type="button" className="icon-btn" aria-label="Close" onClick={() => setCompose(null)}>✕</button></div>
          <div className="db">
            <div className="faint">From <b style={{ color: 'var(--ink)' }}>{st.email}</b></div>
            <label className="f">To<input type="email" required autoFocus placeholder="recruiter@company.com" value={compose.to} onChange={(e) => setCompose({ ...compose, to: e.target.value })} /></label>
            <label className="f">Subject<input required placeholder="Application for Full Stack Developer" value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} /></label>
            <label className="f" style={{ flex: 1, minHeight: 0 }}>Message<textarea required style={{ flex: 1 }} placeholder="Write your message" value={compose.body} onChange={(e) => setCompose({ ...compose, body: e.target.value })} /></label>
          </div>
          <div className="df">
            <button className="btn primary" disabled={busy}><Icon name="send" size={13} />{busy ? 'Sending…' : 'Send'}</button>
            <button type="button" className="btn" onClick={() => setCompose(null)}>Discard</button>
            <span className="faint" style={{ marginLeft: 'auto' }}>{live ? 'Plain text · 1 recipient' : 'Read-only mode: sending is off'}</span>
          </div>
        </form>
      </>)}
    </div>
  );
}
