/**
 * Reads a contact list from CSV / TSV / XLSX / TXT in the browser (no extra packages).
 * Headers can be anything or missing: every cell of every row is scanned for e-mail addresses,
 * and "name", "company" and "phone" columns are used when a header suggests them.
 * Output is one "email, name, company, phone" line per contact, which the outreach parser already understands.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi;
const clean = (s: string) => s.replace(/[\r\n\t,;|]+/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- XLSX (a zip of XML files) ----------
const dec = (t: string) => t.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[n]);

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const DS = (globalThis as any).DecompressionStream;
  if (!DS) throw new Error('This browser cannot open .xlsx files. Save the sheet as .csv and upload that, or use a recent Chrome, Edge or Safari.');
  const stream = new Blob([data as any]).stream().pipeThrough(new DS('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const u8 = new Uint8Array(buf); const dv = new DataView(buf); const files = new Map<string, Uint8Array>();
  let e = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This does not look like a valid .xlsx file.');
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const td = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
    if (!/^xl\/(sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(name)) continue;
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true); const raw = u8.subarray(start, start + csize);
    files.set(name, method === 0 ? raw : method === 8 ? await inflateRaw(raw) : new Uint8Array());
  }
  return files;
}

const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return Math.max(0, n - 1); };
const texts = (x: string) => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => dec(m[1])).join('');

export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf); const td = new TextDecoder();
  const sst = files.get('xl/sharedStrings.xml'); const shared = sst ? [...td.decode(sst).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const rows: string[][] = [];
  for (const name of [...files.keys()].filter((k) => /worksheets\//i.test(k)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    for (const r of td.decode(files.get(name)!).matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
      const row: string[] = [];
      for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const at = c[1]; const ref = /\br="([A-Z]+\d+)"/i.exec(at)?.[1] ?? ''; const t = /\bt="(\w+)"/.exec(at)?.[1] ?? 'n'; const inner = c[2] ?? '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '';
        row[ref ? colIndex(ref) : row.length] = t === 's' ? (shared[+v] ?? '') : t === 'inlineStr' ? texts(inner) : dec(v);
      }
      rows.push(Array.from(row, (x) => x ?? ''));
    }
  }
  return rows;
}

// ---------- CSV / TSV ----------
export function parseDelimited(text: string): string[][] {
  const head = text.split(/\r?\n/, 5).join('\n'); const d = [',', ';', '\t', '|'].map((c) => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// ---------- rows -> contact lines ----------
const NAME_H = /name|person|recruiter|contact|hr\b|poc|spoc/i, NOT_NAME = /company|organi|firm|employer|business|file|job|role|position|title|designation|mail|phone|mobile|number|no\b/i;
const COMP_H = /company|organi[sz]ation|employer|firm|business|startup|\borg\b/i;
const PHONE_H = /phone|mobile|whatsapp|\bcell\b|contact\s*(no|num)|\bph\b/i;
const HEADISH = /name|company|organi|employer|firm|e-?mail|mail|phone|mobile|contact|hr\b|recruiter|designation|title|position|city|location|role|sr\.?\s*no|s\.?no/i;
const looksLikeName = (s: string) => /^[A-Z][a-zA-Z'’.-]+(?: [A-Za-z][a-zA-Z'’.-]*){0,3}$/.test(s) && s.length <= 40;

export function rowsToContacts(rows: string[][]): string[] {
  const cells = rows.map((r) => r.map((c) => (c ?? '').toString().trim()));
  let h = -1;
  for (let i = 0; i < Math.min(cells.length, 15); i++) {
    const r = cells[i].filter(Boolean);
    if (r.length >= 2 && r.every((c) => c.length <= 40 && !c.includes('@')) && r.some((c) => HEADISH.test(c))) { h = i; break; }
    if (r.some((c) => c.includes('@'))) break; // data started without a header
  }
  const hd = h >= 0 ? cells[h].map((c) => c.toLowerCase()) : [];
  const first = hd.findIndex((c) => /first/.test(c) && /name/.test(c)), last = hd.findIndex((c) => /last|sur/.test(c) && /name/.test(c));
  const nameCol = hd.findIndex((c, i) => i !== first && i !== last && NAME_H.test(c) && !NOT_NAME.test(c));
  const compCol = hd.findIndex((c) => COMP_H.test(c)), phoneCol = hd.findIndex((c) => PHONE_H.test(c) && !/mail/.test(c));
  const out: string[] = []; const seen = new Set<string>();
  for (const r of cells.slice(h + 1)) {
    const emails = [...new Set(r.flatMap((c) => c.replace(/mailto:/gi, ' ').match(EMAIL) ?? []).map((e) => e.toLowerCase().replace(/[.]+$/, '')))];
    const phone = phoneCol >= 0 ? (r[phoneCol] ?? '').replace(/[^\d+]/g, '') : '';
    if (!emails.length && !(phone.replace(/\D/g, '').length >= 10)) continue;
    let name = first >= 0 || last >= 0 ? clean(`${r[first] ?? ''} ${r[last] ?? ''}`) : nameCol >= 0 ? clean(r[nameCol] ?? '') : '';
    let company = compCol >= 0 ? clean(r[compCol] ?? '') : '';
    if (h < 0) name = clean(r.find((c) => c && !c.includes('@') && looksLikeName(c)) ?? '');   // no header: only trust clearly name-shaped cells
    if (emails.length > 1) name = '';                                                         // one name cannot belong to several addresses
    const tail = [name || (company ? 'Hiring Team' : ''), company, phone.replace(/\D/g, '').length >= 10 ? phone : ''];
    while (tail.length && !tail[tail.length - 1]) tail.pop();
    (emails.length ? emails : ['']).forEach((e, k) => {
      if (e && seen.has(e)) return; if (e) seen.add(e);
      const t = k === 0 ? tail : tail.slice(0, 2);                                            // a phone number goes with the first address only
      while (t.length && !t[t.length - 1]) t.pop();
      out.push([e, ...t].filter((x, i) => i === 0 ? !!x : true).join(', '));
    });
  }
  return out;
}

export interface FileRead { text: string; found: number | null }

/** Turns one uploaded file into text for the contacts box. `found` is the number of contact rows (null for plain text). */
export async function fileToText(f: File): Promise<FileRead> {
  const ext = (f.name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'xls') throw new Error(`${f.name}: the old .xls format cannot be read here. Open it in Excel, choose Save As .xlsx (or .csv) and upload that.`);
  if (ext === 'xlsx' || ext === 'xlsm') { const lines = rowsToContacts(await readXlsx(await f.arrayBuffer())); return { text: lines.join('\n'), found: lines.length }; }
  const raw = await f.text();
  if (ext === 'csv' || ext === 'tsv') { const lines = rowsToContacts(parseDelimited(raw)); return { text: lines.join('\n'), found: lines.length }; }
  return { text: raw, found: null };
}
