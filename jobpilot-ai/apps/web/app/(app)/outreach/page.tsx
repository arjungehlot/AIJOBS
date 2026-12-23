'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Pill } from '@/components/ui';
import { fileToText } from '@/lib/contactFile';
import { api, errText } from '@/lib/api';
import { BrandMark } from '@/components/brand';
import { Connections } from './connect';
import { Flight } from './flight';
import { ConfirmModal } from './confirm';
import Link from 'next/link';
import './outreach.css';

type Rec = { email: string; phone?: string; name?: string; company?: string };
const isPO = (e: string) => e.endsWith('@phone.jobpilot.invalid');
/** What to show for a contact: the email, the phone, or both. */
const who = (v: Rec) => [isPO(v.email) ? '' : v.email, v.phone ? `📱 +${v.phone}` : ''].filter(Boolean).join(' · ');
/** One line for the paste box: email, phone, name, company. */
const line = (v: Rec) => [isPO(v.email) ? '' : v.email, v.phone ? `+${v.phone}` : '', v.name ?? '', v.company ?? ''].filter(Boolean).join(', ');
type Parsed = { valid: Rec[]; invalid: { line: string; reason: string }[]; duplicates: number; truncated: number; alreadyContacted: string[] };
type Found = Parsed & { seen: number };
type Camp = { id: string; name: string; subject: string; status: string; gapSec: number; nextAt: string | null; note: string | null; counts: Record<string, number>; total: number };
const TONES: Record<string, 'ok' | 'warn' | 'bad' | 'gray' | ''> = { running: 'ok', done: 'ok', paused: 'warn', draft: 'gray', cancelled: 'gray', sent: 'ok', failed: 'bad', queued: 'gray', sending: 'warn', skipped: 'gray' };
const SAMPLE = 'hr@acme.com\nPriya Shah <priya@zetacloud.io>\ntalent@brightpay.in, Ravi Kumar, Brightpay';
const MAX_IMG = 8 * 1024 * 1024;

/** Shrinks big screenshots so the upload stays small and quick to read. */
async function prepImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read that image')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export default function Outreach() {
  const [text, setText] = useState(''); const [parsed, setParsed] = useState<Parsed | null>(null);
  const [resumes, setResumes] = useState<any[]>([]); const [resumeId, setResumeId] = useState('');
  const [name, setName] = useState(''); const [role, setRole] = useState(''); const [subject, setSubject] = useState(''); const [body, setBody] = useState('');
  const [force, setForce] = useState(false); const [gap, setGap] = useState(45); const [extra, setExtra] = useState(true);
  const [lim, setLim] = useState<any>(null); const [camps, setCamps] = useState<Camp[]>([]);
  const [liveId, setLiveId] = useState<string | null>(null); const [live, setLive] = useState<any>(null);
  const [prev, setPrev] = useState<{ subject: string; html: string; whatsapp?: string; resumeName?: string | null } | null>(null); const [prevTab, setPrevTab] = useState<'email' | 'wa'>('email');
  const [channel, setChannel] = useState<'email' | 'wa' | 'both'>('email'); const wa = channel !== 'email'; const mail = channel !== 'wa'; const [waText, setWaText] = useState(''); const [waOpen, setWaOpen] = useState(false);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [undo, setUndo] = useState<string | null>(null); const [aiNote, setAiNote] = useState('');
  const [confirm, setConfirm] = useState<{ icon: string; title: string; message: string; confirmLabel: string; confirmTone: 'primary' | 'danger'; onConfirm: () => void } | null>(null);
  const [shot, setShot] = useState<string | null>(null); const [found, setFound] = useState<Found | null>(null); const [pick, setPick] = useState<Set<string>>(new Set()); const [drag, setDrag] = useState(false); const [secs, setSecs] = useState(0);
  const file = useRef<HTMLInputElement>(null); const imgIn = useRef<HTMLInputElement>(null); const bodyRef = useRef<HTMLTextAreaElement>(null); const liveRef = useRef<HTMLElement>(null);

  const loadLimits = useCallback(() => { api('/outreach/limits').then(setLim).catch(() => undefined); }, []);
  const loadCamps = useCallback(() => api<Camp[]>('/outreach/campaigns').then(setCamps).catch(() => undefined), []);
  const loadLive = useCallback((id: string) => api(`/outreach/campaigns/${id}`).then(setLive).catch(() => undefined), []);
  // Opened from the Campaigns page with ?c=<id>: show that campaign in the live panel.
  useEffect(() => { const id = new URLSearchParams(window.location.search).get('c'); if (id) setLiveId(id); }, []);
  useEffect(() => {
    api<any[]>('/resumes').then((r) => { const withFile = r.filter((x) => (x.fileSize ?? 0) > 0); setResumes(withFile); if (withFile[0]) setResumeId(String(withFile[0]._id)); }).catch(() => undefined);
    api('/outreach/limits').then(setLim).catch(() => undefined); loadCamps();
  }, [loadCamps]);
  useEffect(() => {
    if (!text.trim()) { setParsed(null); return; }
    const t = setTimeout(() => { api<Parsed>('/outreach/parse', { body: { text } }).then(setParsed).catch(() => undefined); }, 350);
    return () => clearTimeout(t);
  }, [text]);

  // The live panel follows the running campaign (or the newest one) and refreshes every few seconds while sending.
  const runningCamp = camps.find((c) => c.status === 'running');
  useEffect(() => { if (!liveId) { const c = runningCamp ?? camps.find((x) => x.status === 'paused'); if (c) setLiveId(c.id); } }, [camps, liveId, runningCamp]);
  useEffect(() => { if (liveId) loadLive(liveId); else setLive(null); }, [liveId, loadLive]);
  const liveRunning = live?.status === 'running' || !!runningCamp;
  useEffect(() => {
    if (!liveRunning) return;
    const t = setInterval(() => { loadCamps(); if (liveId) loadLive(liveId); api('/outreach/limits').then(setLim).catch(() => undefined); }, 3000);
    return () => clearInterval(t);
  }, [liveRunning, liveId, loadCamps, loadLive]);

  // Paste a screenshot anywhere on the page.
  useEffect(() => {
    const h = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); readImage(f); }
    };
    window.addEventListener('paste', h); return () => window.removeEventListener('paste', h);
  });

  useEffect(() => { if (busy !== 'img') { setSecs(0); return; } const t = setInterval(() => setSecs((x) => x + 1), 1000); return () => clearInterval(t); }, [busy]);
  async function readImage(f: Blob) {
    if (f.size > MAX_IMG * 2) { setErr('That image is too large. Use one under 16 MB.'); return; }
    setBusy('img'); setErr(''); setOk(''); setFound(null);
    try {
      const data = await prepImage(f); setShot(data);
      const r = await Promise.race([
        api<Found>('/outreach/from-image', { body: { image: data } }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Reading took too long. Try a smaller crop of the screenshot, or try again.')), 45_000)),
      ]);
      if (!r.valid.length) { setErr('No emails or phone numbers were found in that image. Try a sharper or larger screenshot.'); return; }
      if (r.valid.some((v) => v.phone) && lim?.whatsapp?.configured) setChannel((c) => (c === 'email' ? 'both' : c));
      // Auto-insert new (non-already-contacted) emails straight into the textarea.
      const newEmails = r.valid.filter((v) => !r.alreadyContacted.includes(v.email));
      const lines = newEmails.map(line);
      if (lines.length > 0) {
        setText((t) => (t.trim() ? t.trimEnd() + '\n' : '') + lines.join('\n'));
        setOk(`Added ${lines.length} contact${lines.length === 1 ? '' : 's'} from the image.${r.alreadyContacted.length ? ` (${r.alreadyContacted.length} already contacted, skipped)` : ''}`);
      } else {
        setOk(`${r.valid.length} contact${r.valid.length === 1 ? '' : 's'} found but all were already contacted recently.`);
      }
      // Show the found panel only when some were already contacted so the user can optionally add those too.
      if (r.alreadyContacted.length > 0) { setFound(r); setPick(new Set()); } else { setFound(null); setShot(null); }
    } catch (e) { setErr(e instanceof Error && !('status' in e) ? e.message : errText(e)); } finally { setBusy(''); }
  }
  function addPicked() {
    if (!found) return; const lines = found.valid.filter((v) => pick.has(v.email)).map(line);
    setText((t) => (t.trim() ? t.trimEnd() + '\n' : '') + lines.join('\n')); setOk(`Added ${lines.length} email${lines.length === 1 ? '' : 's'} from the image.`); setFound(null); setShot(null);
  }

  const poN = parsed?.valid.filter((v) => isPO(v.email)).length ?? 0; const phN = parsed?.valid.filter((v) => v.phone).length ?? 0;
  const n = !mail ? phN : wa ? (parsed?.valid.length ?? 0) : (parsed?.valid.length ?? 0) - poN;
  const minutes = Math.max(1, Math.round((n * gap * 1.3) / 60));
  const post = useMemo(() => { const p = text.split(/\r?\n/).filter((l) => !/[\w.+-]+@[\w-]+\.[\w.-]+/.test(l)).join('\n').trim(); return p.length >= 120 ? p.slice(0, 8000) : ''; }, [text]);
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const waLinked = !!lim?.whatsapp?.configured;
  const checks = [
    { ok: n > 0, t: n ? `${n} contact${n > 1 ? 's' : ''}` : !mail ? 'Add phone numbers' : 'Add contacts' }, { ok: !!resumeId, t: resumeId ? 'Resume' : 'Pick resume' },
    { ok: true, t: name.trim() ? 'Name' : 'Name · auto' },
    ...(mail ? [{ ok: true, t: subject.trim().length >= 3 && body.trim().length >= 20 ? 'Message' : 'Message · AI writes' }, { ok: n === poN && poN > 0 ? true : !!lim?.gmailConnected, t: lim?.gmailConnected ? 'Gmail' : 'Connect Gmail' }]
      : [{ ok: true, t: waText.trim() ? 'Message' : 'Message · auto' }]),
    ...(wa ? [{ ok: waLinked && phN > 0, t: !waLinked ? 'Connect WhatsApp' : phN ? `${phN} on WhatsApp` : 'No phone numbers' }] : []),
  ];
  const ready = n > 0 && !!resumeId && (mail || waLinked);
  const noMsg = mail && (subject.trim().length < 3 || body.trim().length < 20);

  async function draft() {
    setBusy('draft'); setErr('');
    try { const d = await api<{ subject: string; body: string; role?: string; whatsapp?: string }>('/outreach/draft', { body: { role: role || undefined, post: post || undefined } }); setUndo(body.trim() ? body : null); setSubject(d.subject); setBody(d.body); setPrev(null); if (d.role && (post || !role.trim())) setRole(d.role); if (d.whatsapp) { setWaText(d.whatsapp); if (wa) setWaOpen(true); } setAiNote(mail ? 'Fresh draft written by AI. Edit freely or enhance it.' : d.whatsapp ? 'WhatsApp message written by AI. Edit it freely.' : 'Type the role you want, then press the AI button.'); }
    catch (e) { setErr(errText(e)); } finally { setBusy(''); }
  }
  async function enhance(action: string) {
    if (body.trim().length < 20) { setErr('Write or generate a message first, then enhance it.'); return; }
    setBusy('ai:' + action); setErr(''); setAiNote('');
    try { const r = await api<{ body: string }>('/outreach/enhance', { body: { body, action } }); setUndo(body); setBody(r.body); setPrev(null); setAiNote('Updated by AI. Read it once before sending.'); }
    catch (e) { setErr(errText(e)); } finally { setBusy(''); }
  }
  function insertTag(tag: string) {
    const el = bodyRef.current; if (!el) { setBody((b) => b + tag); return; }
    const a = el.selectionStart ?? body.length, z = el.selectionEnd ?? a; setBody(body.slice(0, a) + tag + body.slice(z));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); });
  }
  async function preview() {
    setBusy('prev'); setErr('');
    try { setPrev(await api('/outreach/preview', { body: { subject, body, resumeId: resumeId || undefined, waText: waText.trim() || undefined } })); setPrevTab(mail ? 'email' : 'wa'); } catch (e) { setErr(errText(e)); } finally { setBusy(''); }
  }
  async function create(start: boolean) {
    if (start) {
      setConfirm({
        icon: '📨',
        title: 'Start campaign?',
        message: `Message ${n} contact${n === 1 ? '' : 's'} one by one${!mail ? ' on WhatsApp only (no email)' : wa ? ' by email and WhatsApp' : ' from your Gmail'} — about ${minutes} minute${minutes === 1 ? '' : 's'} in total, each with your resume attached.${force ? ' People contacted in the last 60 days will get it AGAIN; repeat messages can get your number blocked.' : ''}${noMsg ? ' You have not written a message, so AI will write one from your resume.' : ''}`,
        confirmLabel: 'Yes, start sending',
        confirmTone: 'primary',
        onConfirm: () => { setConfirm(null); _create(true); },
      });
      return;
    }
    _create(false);
  }
  async function _create(start: boolean) {
    setBusy(start ? 'start' : 'save'); setErr(''); setOk('');
    try {
      let subj = subject, bod = body, wat = waText.trim();
      if (noMsg) { const d = await api<{ subject: string; body: string; role?: string; whatsapp?: string }>('/outreach/draft', { body: { role: role || undefined, post: post || undefined } }); subj = d.subject; bod = d.body; setSubject(subj); setBody(bod); if (d.role && !role.trim()) setRole(d.role); if (d.whatsapp && !wat) { wat = d.whatsapp; setWaText(wat); } setAiNote('You had not written a message, so AI drafted one from your resume. Edit it any time.'); }
      const nm = name.trim() || `Outreach ${new Date().toLocaleDateString([], { day: 'numeric', month: 'short' })} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; if (!name.trim()) setName(nm);
      const r = await api('/outreach/campaigns', { body: { name: nm, email: mail, subject: mail ? subj : '', body: mail ? bod : '', resumeId, includeExtraFiles: extra, gapSec: gap, force, recipientsText: text, start, whatsapp: wa, waText: wat || undefined } });
      setOk(start ? `Started: ${r.recipients} contact${r.recipients === 1 ? '' : 's'} are messaged one by one${!mail ? ' (WhatsApp only)' : wa ? ' (email + WhatsApp)' : ''}. Watch the live panel.${r.skippedPhoneOnly ? ` ${r.skippedPhoneOnly} phone-only contact${r.skippedPhoneOnly === 1 ? ' was' : 's were'} left out because WhatsApp is off.` : ''}${r.skippedNoPhone ? ` ${r.skippedNoPhone} without a phone number left out.` : ''}` : `Saved as a draft with ${r.recipients} recipients.`);
      setLiveId(r.id); if (start) { setForce(false); setText(''); setParsed(null); setPrev(null); setTimeout(() => liveRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300); }
      loadCamps(); loadLive(r.id); api('/outreach/limits').then(setLim);
    } catch (e) { setErr(errText(e)); } finally { setBusy(''); }
  }
  async function act(id: string, what: 'start' | 'pause' | 'cancel' | 'retry') {
    if (what === 'cancel') {
      setConfirm({
        icon: '🛑',
        title: 'Cancel campaign?',
        message: 'Emails already sent stay sent. The remaining queued emails will not be sent.',
        confirmLabel: 'Yes, cancel it',
        confirmTone: 'danger',
        onConfirm: () => { setConfirm(null); _act(id, 'cancel'); },
      });
      return;
    }
    _act(id, what);
  }
  async function _act(id: string, what: 'start' | 'pause' | 'cancel' | 'retry') {
    setErr(''); try { await api(`/outreach/campaigns/${id}/${what}`, { body: {} }); await loadCamps(); setLiveId(id); await loadLive(id); } catch (e) { setErr(errText(e)); }
  }
  function resendSkipped(id: string, count: number) {
    setConfirm({
      icon: '🔁', title: `Send again to ${count} contact${count === 1 ? '' : 's'}?`,
      message: 'They were already contacted in the last 60 days, so they will get a second message with your resume. Repeat messages can get a WhatsApp number blocked. Sending starts now.',
      confirmLabel: 'Yes, send again', confirmTone: 'primary',
      onConfirm: async () => {
        setConfirm(null); setErr('');
        try { await api(`/outreach/campaigns/${id}/resend-skipped`, { body: {} }); await loadCamps(); await loadLive(id); } catch (e) { setErr(errText(e)); }
      },
    });
  }
  async function onFiles(list: FileList | null) {
    const files = Array.from(list ?? []); if (!files.length) return; setErr(''); setOk(''); setBusy('file');
    const add: string[] = []; const notes: string[] = []; const errs: string[] = [];
    for (const f of files) {
      try { const r = await fileToText(f); if (r.text.trim()) add.push(r.text.trim()); notes.push(r.found === null ? f.name : `${r.found} contact${r.found === 1 ? '' : 's'} from ${f.name}`); if (r.found === 0) errs.push(`${f.name}: no email addresses found in any column.`); }
      catch (e) { errs.push(e instanceof Error ? e.message : `Could not read ${f.name}.`); }
    }
    if (add.length) setText((t) => (t.trim() ? t.trimEnd() + '\n' : '') + add.join('\n'));
    if (notes.length && add.length) setOk(`Added ${notes.join(', ')}.`); if (errs.length) setErr(errs.join(' '));
    setBusy('');
  }

  const used = lim ? Math.min(100, Math.round((lim.sentLast24h / lim.dailyLimit) * 100)) : 0;
  const cur = useMemo(() => resumes.find((r) => String(r._id) === resumeId), [resumes, resumeId]);
  const AI_ACTIONS: [string, string][] = [['improve', 'Improve'], ['shorter', 'Shorter'], ['friendlier', 'Friendlier'], ['formal', 'Formal'], ['confident', 'Confident'], ['grammar', 'Fix grammar']];

  // live tracker figures
  const recs: any[] = live?.recipients ?? [];
  const cnt = (s: string) => recs.filter((r) => r.status === s).length;
  const sentN = cnt('sent'), failN = cnt('failed'), skipN = cnt('skipped'), total = recs.length;
  const pct = total ? Math.round(((sentN + failN + skipN) / total) * 100) : 0;
  const sending = live?.status === 'running';
  const repeatN = recs.filter((r) => r.status === 'skipped' && /^Already/.test(r.error ?? '')).length;

  return (
    <div className="ou ox">
      <div className="ox-top">
      <header className="ou-bar-top">
        <div className="ou-ttl"><span className="ou-logo"><BrandMark size={34} /></span><div><h1>HR Outreach</h1><small>AI writes it, the agent sends it one by one with your resume</small></div></div>
        <div className="ou-pills">
          <span className="ou-pill"><b>{n}</b> ready{n > 0 && <em>· ≈{minutes} min</em>}</span>
          <span className="ou-pill"><b>{lim?.sentLast24h ?? 0}</b>/{lim?.dailyLimit ?? 50} today<span className="ou-mini"><i style={{ width: `${used}%` }} /></span></span>
          <span className={`ou-pill ${lim?.mailMode === 'gmail' ? '' : 'warn'}`}>{lim?.mailMode === 'gmail' ? 'Live sending' : 'Test mode'}</span>
        </div>
      </header>


      <Connections lim={lim} onChange={loadLimits} />
      </div>
      {err && <div className="msg err" role="alert">{err}</div>}{ok && <div className="msg ok" role="status">{ok}</div>}
      <Flight live={live} gmail={!!lim?.gmailConnected} waReady={!!lim?.whatsapp?.connected} waOn={wa} mailOn={mail} />

      <div className="ou-cols">
        {/* ---------- column A: recipients ---------- */}
        <section className="card ou-c">
          <div className="ou-h"><span className="ou-n">1</span><h2>Who to contact</h2><span className="sp" />{n > 0 && <Pill tone="ok">{n} ready</Pill>}</div>

          <div className={`ou-drop ${drag ? 'drag' : ''} ${busy === 'img' ? 'busy' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f?.type.startsWith('image/')) readImage(f); }}>
            <input ref={imgIn} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) readImage(f); e.target.value = ''; }} />
            {shot ? <img src={shot} alt="Your screenshot" /> : <span className="ou-drop-ic"><Icon name="file" size={18} /></span>}
            <div className="ou-drop-t">
              {busy === 'img' ? <><b>AI is reading your image…</b><small>Finding every email and phone number · {secs}s</small></> : <><b>Paste a screenshot of HR emails or numbers</b><small>Press <kbd>Ctrl</kbd>+<kbd>V</kbd>, drop an image, or <button type="button" onClick={() => imgIn.current?.click()}>choose a file</button></small></>}
            </div>
            {busy === 'img' && <span className="ou-scan" />}
          </div>

          {/* Only shown when some emails were already contacted — lets user optionally add them too */}
          {found && found.alreadyContacted.length > 0 && (
            <div className="ou-found">
              <div className="ou-found-h"><b>Already contacted ({found.alreadyContacted.length})</b><span className="sp" />
                <button type="button" onClick={() => setPick(new Set(found.alreadyContacted))}>All</button><button type="button" onClick={() => setPick(new Set())}>None</button></div>
              <div className="ou-found-l">{found.valid.filter((v) => found.alreadyContacted.includes(v.email)).map((v, i) => {
                const on = pick.has(v.email);
                return <label key={v.email} className={on ? 'on' : ''} style={{ animationDelay: `${Math.min(i, 20) * 40}ms` }}><input type="checkbox" checked={on} onChange={() => setPick((s) => { const x = new Set(s); on ? x.delete(v.email) : x.add(v.email); return x; })} /><span>{v.name ? `${v.name} · ` : ''}{who(v)}</span><em>messaged</em></label>;
              })}</div>
              <div className="ou-found-f"><span className="faint">These were recently contacted. Add anyway?</span><button type="button" className="btn sm primary" onClick={addPicked} disabled={pick.size === 0}>Add {pick.size} selected</button></div>
            </div>
          )}

          <textarea className="ou-ta" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} aria-label="HR email addresses" />
          <div className="ou-row">
            <input ref={file} type="file" multiple accept=".csv,.tsv,.txt,.xlsx,.xlsm,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
            <button type="button" className="btn sm" onClick={() => file.current?.click()}><Icon name="file" size={12} />{busy === 'file' ? 'Reading…' : 'Excel / CSV / TXT'}</button>
            <button type="button" className="btn sm" onClick={() => setText(SAMPLE)}>Example</button>
            {text && <button type="button" className="btn sm" onClick={() => setText('')}>Clear</button>}
          </div>
          {post && <div className="ou-row" style={{ alignItems: 'center', gap: 8 }}><span className="faint" style={{ flex: 1 }}>📄 Job post detected. AI reads it and writes the email and WhatsApp message for that role.</span><button type="button" className="btn sm primary" onClick={draft} disabled={!!busy}>{busy === 'draft' ? 'Writing…' : 'Write from this post'}</button></div>}
          {parsed ? (
            <div className="ou-parse">
              <div className="ou-row">
                <Pill tone="ok">{parsed.valid.length} valid</Pill>
                {parsed.duplicates > 0 && <Pill tone="gray">{parsed.duplicates} duplicate</Pill>}
                {parsed.invalid.filter((i) => !/^No email/.test(i.reason)).length > 0 && <Pill tone="bad">{parsed.invalid.filter((i) => !/^No email/.test(i.reason)).length} skipped</Pill>}
                {parsed.invalid.filter((i) => /^No email/.test(i.reason)).length > 0 && <Pill tone="gray">{parsed.invalid.filter((i) => /^No email/.test(i.reason)).length} lines without email ignored</Pill>}
                {parsed.truncated > 0 && <Pill tone="warn">{parsed.truncated} over limit</Pill>}
                {parsed.alreadyContacted.length > 0 && <Pill tone="warn">{parsed.alreadyContacted.length} contacted lately</Pill>}
                {phN > 0 && <Pill tone={wa ? 'ok' : 'gray'}>📱 {phN} with phone</Pill>}
                {poN > 0 && !wa && <Pill tone="warn">{poN} phone-only: choose WhatsApp</Pill>}
                {!mail && parsed.valid.length > phN && <Pill tone="warn">{parsed.valid.length - phN} without phone: skipped</Pill>}
              </div>
              <div className="ou-chips">{parsed.valid.slice(0, 60).map((v) => <span key={v.email} title={v.company ?? ''}>{who(v)}</span>)}{parsed.valid.length > 60 && <span>+{parsed.valid.length - 60}</span>}</div>
              {parsed.invalid.some((i) => !/^No email/.test(i.reason)) && <ul className="ou-bad">{parsed.invalid.filter((i) => !/^No email/.test(i.reason)).slice(0, 3).map((i, k) => <li key={k}><code>{i.line}</code> {i.reason}</li>)}</ul>}
            </div>
          ) : <p className="faint ou-hint">Paste text or upload an Excel / CSV file with any column names: every email in it is found automatically. Up to 100 per campaign.</p>}
        </section>

        {/* ---------- column B: compose ---------- */}
        <section className="card ou-c ou-compose">
          <div className="ou-h"><span className="ou-n">2</span><h2>{mail ? 'Write the email' : 'Write the WhatsApp message'}</h2><span className="sp" />{cur && <span className="faint ou-att"><Icon name="file" size={11} />{cur.fileName}</span>}</div>
          <div className="ou-ai">
            <div className="ou-ai-row">
              <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Role you want, e.g. Full Stack Developer" maxLength={120} aria-label="Role you want" />
              <button type="button" className="ou-ai-go icon-only" onClick={draft} disabled={!!busy} title={busy === 'draft' ? 'Writing…' : body.trim() ? 'Rewrite with AI' : 'Write with AI'} aria-label={busy === 'draft' ? 'Writing email…' : body.trim() ? 'Rewrite email with AI' : 'Write email with AI'}>{busy === 'draft' ? <span className="spin" style={{ width: 14, height: 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)', borderTopColor: '#fff' }} /> : <Icon name="spark" size={16} />}</button>
            </div>
            {mail && <div className="ou-ai-chips" role="group" aria-label="Enhance the text">
              <span>Enhance</span>
              {AI_ACTIONS.map(([k, label]) => <button key={k} type="button" onClick={() => enhance(k)} disabled={!!busy || body.trim().length < 20}>{busy === 'ai:' + k ? '…' : label}</button>)}
              {undo !== null && <button type="button" className="ou-undo" onClick={() => { setBody(undo); setUndo(null); setAiNote(''); }}>↶ Undo</button>}
            </div>}
            {aiNote && <div className="ou-ai-note">{aiNote}</div>}
          </div>
          {mail ? <>
          <label className="f ou-f">Subject<input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} placeholder="Full Stack Developer — Your Name" /></label>
          <div className="f ou-f">
            <div className="ou-lab"><span>Message</span><span className="faint">{words} words</span></div>
            <textarea ref={bodyRef} className="ou-ta" rows={7} value={body} onChange={(e) => setBody(e.target.value)} maxLength={8000} aria-label="Message" placeholder={'Hello {{name}},\n\nI am writing to ask whether {{company}} has openings for…\n\nTip: press the AI button (✨) to draft this from your resume.'} />
            <div className="ou-tags"><span>Insert</span>{['{{name}}', '{{first_name}}', '{{company}}'].map((t) => <button key={t} type="button" onClick={() => insertTag(t)}>{t}</button>)}<small className="faint">Signature is added automatically.</small></div>
          </div>
          </> : (
          <div className="f ou-f ox-watext">
            <div className="ou-lab"><span>Message (optional)</span><span className="faint">{waText.length}/1000</span></div>
            <textarea className="ou-ta" rows={7} maxLength={1000} value={waText} onChange={(e) => { setWaText(e.target.value); setPrev(null); }} aria-label="WhatsApp message" placeholder={'Leave empty to use the ready-made message, or write your own, e.g.\nI am a Full Stack developer and would like to apply at {{company}}.'} />
            <small className="faint">The greeting, your name and your resume are added automatically. Press Preview to see it.</small>
          </div>)}
        </section>

        {/* ---------- column C: settings + live ---------- */}
        <div className="ou-side">
          <section className="card ou-c">
            <div className="ou-h"><span className="ou-n">3</span><h2>Send settings</h2></div>
            <label className="f ou-f">Campaign name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Node.js jobs, November" maxLength={120} /></label>
            <label className="f ou-f">Resume to attach
              <select value={resumeId} onChange={(e) => setResumeId(e.target.value)}>{resumes.length === 0 && <option value="">Upload a resume PDF first</option>}{resumes.map((r) => <option key={r._id} value={r._id}>{r.title} · {r.fileName}</option>)}</select>
              {resumes.length === 0 && <span className="faint">Add a PDF in <a href="/resumes" style={{ color: 'var(--primary-600)' }}>Resume Studio</a>.</span>}
            </label>
            <div className="ou-two">
              <label className="f ou-f">Gap<select value={gap} onChange={(e) => setGap(Number(e.target.value))}>{[10, 15, 20, 30, 45, 60, 90, 120, 180].map((s) => <option key={s} value={s}>{s >= 60 ? `${s / 60} min` : `${s} sec`}</option>)}</select></label>
              <label className="ou-check"><input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} /><span>Extra files</span></label>
            </div>
            <div className={`ou-wa ${wa ? 'on' : ''}`}>
              <div className="ox-seg" role="radiogroup" aria-label="Send by">
                {([['email', '✉ Email'], ['wa', '💬 WhatsApp'], ['both', 'Both']] as const).map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={channel === k} className={channel === k ? 'on' : ''} disabled={k !== 'email' && !waLinked} onClick={() => { setChannel(k); setPrev(null); }}>{label}</button>)}
              </div>
              <div className="faint">{!waLinked ? (lim?.whatsapp?.note ?? 'Checking WhatsApp…') : !wa ? 'Only email is sent.' : !phN ? 'Add phone numbers (or paste a screenshot that shows them).' : `${!mail ? 'Only WhatsApp is sent, no email. ' : ''}${phN} contact${phN === 1 ? ' has' : 's have'} a phone number.`}</div>
              {wa && mail && <button type="button" className="ou-lnk" onClick={() => setWaOpen(!waOpen)}>{waOpen ? 'Hide' : 'Customise'} WhatsApp message ▾</button>}
              {wa && mail && waOpen && <textarea className="ou-ta" rows={4} maxLength={1000} value={waText} onChange={(e) => setWaText(e.target.value)} placeholder={'Optional. Replaces the middle of the message, e.g.\nI am a Full Stack developer and would like to apply at {{company}}.'} />}
            </div>
            <label className="ou-check ox-force"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /><span>Send even if contacted in the last 60 days</span></label>
            {gap < 30 && <div className="faint ou-warn">Very fast sending can look like spam to Gmail. For many emails, 30 sec or more is safer.</div>}
          </section>

          <section className="card ou-c ou-live" ref={liveRef as any}>
            <div className="ou-h"><h2>Live sending</h2><span className="sp" />{live && <Pill tone={TONES[live.status] ?? ''}>{live.status}</Pill>}</div>
            {!live ? (
              <div className="ou-idle"><small>Start a campaign to see progress for each contact here.</small></div>
            ) : (
              <>
                <div className="ou-meter"><div className="ou-ring" style={{ ['--p' as any]: pct }}><b>{pct}%</b></div>
                  <div className="ou-num"><span><b className="g">{sentN}</b> sent</span><span><b>{total - sentN - failN - skipN}</b> waiting</span>{failN > 0 && <span><b className="r">{failN}</b> failed</span>}{skipN > 0 && <span><b>{skipN}</b> skipped</span>}</div></div>
                <div className="ou-names"><b>{live.name}</b>{sending && live.nextAt ? <small>next at {new Date(live.nextAt).toLocaleTimeString()}</small> : null}</div>
                {live.note && <div className="msg warn" style={{ margin: 0 }}>{live.note}</div>}
                {repeatN > 0 && live.status !== 'cancelled' && <div className="msg warn" style={{ margin: 0, display: 'grid', gap: 6 }}>
                  <span>{repeatN} skipped: already contacted in the last 60 days.</span>
                  <button type="button" className="btn sm primary" style={{ justifySelf: 'start' }} onClick={() => resendSkipped(live.id, repeatN)}>Send to them anyway</button>
                </div>}
                <div className="ou-feed">{recs.map((r) => (
                  <div key={r.email} className={`ou-r ${r.status}`}>
                    <span className="ou-st">{r.status === 'sent' ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : r.status === 'failed' ? '!' : r.status === 'sending' ? <i className="ou-spin" /> : r.status === 'skipped' ? '–' : ''}</span>
                    <span className="ou-em">{r.name ? <b>{r.name}</b> : null}{r.email}</span>
                    <span className="ou-ch">{!r.phoneOnly && <i className={r.status} title="Email">✉</i>}{r.phone && live.whatsapp && <i className={`wa ${r.waStatus ?? (r.status === 'sending' ? 'sending' : '')}`} title={r.waError ?? 'WhatsApp'}>💬</i>}</span>
                    <small>{r.status === 'sent' ? (r.waStatus === 'failed' ? 'sent · WA failed' : 'sent ✓') : r.status === 'sending' ? 'sending…' : r.status === 'failed' ? (r.error ?? r.waError ?? 'failed') : r.status === 'skipped' && /^Already/.test(r.error ?? '') ? <span title={r.error}>sent earlier</span> : r.status}</small>
                  </div>))}</div>
                <div className="ou-row">
                  {live.status === 'running' && <button className="btn sm" onClick={() => act(live.id, 'pause')}><Icon name="pause" size={12} />Pause</button>}
                  {(live.status === 'paused' || live.status === 'draft') && <button className="btn sm primary" onClick={() => act(live.id, 'start')}><Icon name="send" size={12} />{live.status === 'draft' ? 'Start' : 'Resume'}</button>}
                  {failN > 0 && <button className="btn sm" onClick={() => act(live.id, 'retry')}>Retry failed</button>}
                  {['running', 'paused', 'draft'].includes(live.status) && <button className="btn sm" onClick={() => act(live.id, 'cancel')}>Cancel</button>}
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      <div className="ou-bottom card">
        <ul className="ou-checks">{checks.map((c) => <li key={c.t} className={c.ok ? 'ok' : ''}><i>{c.ok ? '✓' : ''}</i>{c.t}</li>)}</ul>
        <span className="sp" />
        <button type="button" className="btn sm" onClick={preview} disabled={(mail && !body.trim()) || !!busy}><Icon name="search" size={13} />{busy === 'prev' ? 'Building…' : 'Preview'}</button>
        <button type="button" className="btn sm" onClick={() => create(false)} disabled={!ready || !!busy}>Save draft</button>
        <button type="button" className="btn primary ou-start" onClick={() => create(true)} disabled={!ready || !!busy}><Icon name="send" size={14} />{busy === 'start' ? 'Starting…' : `Start sending${n ? ` to ${n}` : ''}`}</button>
      </div>

      <Link className="card ox-all" href="/outreach/campaigns"><Icon name="kanban" size={15} /><b>Manage all campaigns</b><span className="faint">{camps.length} total</span><span className="sp" /><Icon name="arrow" size={15} /></Link>

      {prev && (
        <div className="ou-modal" role="dialog" aria-modal="true" aria-label="Email preview" onClick={() => setPrev(null)}>
          <div className="ou-modal-in" onClick={(e) => e.stopPropagation()}>
            <div className="ou-sub">
              <span className="ou-tabs">{mail && <button type="button" className={prevTab === 'email' ? 'on' : ''} onClick={() => setPrevTab('email')}>✉ Email</button>}{wa && <button type="button" className={prevTab === 'wa' ? 'on' : ''} onClick={() => setPrevTab('wa')}>💬 WhatsApp</button>}</span>
              <span className="ou-subj">{prevTab === 'email' ? <><b>Subject:</b> {prev.subject}</> : 'Sample recipient: Priya Sharma, Acme Technologies'}</span><button className="btn sm" onClick={() => setPrev(null)}>Close</button></div>
            {prevTab === 'email' ? <iframe title="Email preview" sandbox="" srcDoc={prev.html} /> : (
              <div className="wa-chat"><div className="wa-bub"><div className="wa-doc"><span>PDF</span><b>{prev.resumeName ?? 'resume.pdf'}</b></div><div className="wa-txt">{prev.whatsapp}</div><small>now ✓✓</small></div></div>
            )}
          </div>
        </div>
      )}
      {confirm && (
        <ConfirmModal
          icon={confirm.icon}
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          confirmTone={confirm.confirmTone}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
