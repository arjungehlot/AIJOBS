import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { env } from '../common/env';

export type WaLinkState = 'disconnected' | 'connecting' | 'qr' | 'connected';
export interface WaLink { state: WaLinkState; qr: string | null; phone: string | null; name: string | null; error: string | null }
export class WaWebError extends Error { constructor(message: string, readonly accountWide = false) { super(message); } }

interface Session { link: WaLink; sock: any; closed: boolean; retry?: NodeJS.Timeout; sent: Map<string, string> }

// Baileys is an ES module and this API compiles to CommonJS. A plain import() would be rewritten to require() by tsc.
const esm = new Function('s', 'return import(s)') as (s: string) => Promise<any>;
const blank = (): WaLink => ({ state: 'disconnected', qr: null, phone: null, name: null, error: null });
const silent: any = { level: 'silent', child: () => silent, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };

/**
 * Links a user's own WhatsApp by QR code (the "Linked devices" feature) and sends from it.
 * Unofficial protocol. Needs a long-running Node server: it keeps a socket open and saves the login on disk,
 * so it does not work on serverless hosting, and only one API instance may run it.
 */
@Injectable()
export class WaWebService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('WhatsAppWeb');
  private readonly sessions = new Map<string, Session>();

  /** False on serverless hosts, where a socket cannot stay open. */
  get supported() { return !process.env.VERCEL; }
  private dir(userId: string) {
    if (!/^[a-f0-9]{24}$/i.test(userId)) throw new WaWebError('Invalid user');
    return join(env.waSessionDir, userId);
  }
  /** A login that finished pairing (an unscanned QR also writes creds.json, without `me`). */
  private paired(userId: string) {
    try { return !!JSON.parse(readFileSync(join(this.dir(userId), 'creds.json'), 'utf8'))?.me?.id; } catch { return false; }
  }
  /** True when this user has linked a number before (even if the socket is reconnecting right now). */
  hasSession(userId: string) { return this.supported && this.paired(userId); }
  link(userId: string): WaLink { return { ...(this.sessions.get(userId)?.link ?? blank()) }; }

  onModuleInit() {
    if (!this.supported || !existsSync(env.waSessionDir)) return;
    for (const id of readdirSync(env.waSessionDir)) {
      if (/^[a-f0-9]{24}$/i.test(id) && this.paired(id)) void this.connect(id);
    }
  }
  onModuleDestroy() { for (const s of this.sessions.values()) { s.closed = true; clearTimeout(s.retry); s.sock?.end(undefined); } this.sessions.clear(); }

  /** Starts (or returns) the session. The QR code appears in link() a moment later. */
  async connect(userId: string): Promise<WaLink> {
    if (!this.supported) throw new WaWebError('QR linking needs an always-running server. It cannot run on serverless hosting such as Vercel.', true);
    const cur = this.sessions.get(userId);
    if (cur && cur.link.state !== 'disconnected') return this.link(userId);
    clearTimeout(cur?.retry);
    const s: Session = { link: { ...blank(), state: 'connecting' }, sock: null, closed: false, sent: cur?.sent ?? new Map() };
    this.sessions.set(userId, s);
    await this.open(userId, s);
    return this.link(userId);
  }

  private async open(userId: string, s: Session) {
    try {
      const baileys = await esm('@whiskeysockets/baileys');
      const { state, saveCreds } = await baileys.useMultiFileAuthState(this.dir(userId));
      const latest = await baileys.fetchLatestBaileysVersion().catch(() => null);
      if (s.closed) return;
      const make = baileys.makeWASocket ?? baileys.default;
      const sock = make({ auth: state, logger: silent, browser: baileys.Browsers.appropriate('JobPilot AI'), markOnlineOnConnect: false, syncFullHistory: false, ...(latest?.version ? { version: latest.version } : {}) });
      s.sock = sock;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', (u: any) => { void this.onUpdate(userId, s, u, baileys).catch((e) => this.log.warn(String(e?.message ?? e))); });
    } catch (e: any) {
      this.log.warn(`could not start: ${String(e?.message ?? e).slice(0, 160)}`);
      s.link = { ...blank(), error: 'Could not start WhatsApp. Check the server log and try again.' };
    }
  }

  private async onUpdate(userId: string, s: Session, u: any, baileys: any) {
    if (s.closed || this.sessions.get(userId) !== s) return;
    if (u.qr) {
      const qr = await QRCode.toDataURL(u.qr, { width: 320, margin: 1, color: { dark: '#0F172A', light: '#FFFFFF' } });
      if (!s.closed && s.link.state !== 'connected') s.link = { ...blank(), state: 'qr', qr };
    }
    if (u.connection === 'open') {
      const id = String(s.sock?.user?.id ?? '').split(/[:@]/)[0];
      s.link = { state: 'connected', qr: null, phone: id ? `+${id}` : null, name: s.sock?.user?.name ?? null, error: null };
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (code === baileys.DisconnectReason.loggedOut) {
        await rm(this.dir(userId), { recursive: true, force: true });
        s.link = { ...blank(), error: 'WhatsApp was unlinked from the phone. Scan a new QR code.' };
      } else if (code === baileys.DisconnectReason.connectionReplaced) {
        s.link = { ...blank(), error: 'This WhatsApp session was opened somewhere else.' };
      } else if (code !== baileys.DisconnectReason.restartRequired && !this.paired(userId)) {
        const shown = s.link.state === 'qr';
        await rm(this.dir(userId), { recursive: true, force: true });
        s.link = { ...blank(), error: shown ? 'The QR code expired. Generate a new one.' : 'Could not reach WhatsApp. Check the server’s internet connection and try again.' };
      } else {
        // Normal right after scanning (restart required), or a network drop: reconnect with the saved login.
        s.link = { ...blank(), state: 'connecting' };
        s.retry = setTimeout(() => { if (!s.closed) void this.open(userId, s); }, code === baileys.DisconnectReason.restartRequired ? 300 : 5000);
      }
    }
  }

  async logout(userId: string): Promise<WaLink> {
    const s = this.sessions.get(userId);
    if (s) {
      s.closed = true; clearTimeout(s.retry);
      if (s.link.state === 'connected') await s.sock?.logout().catch(() => undefined);
      s.sock?.end(undefined); this.sessions.delete(userId);
    }
    await rm(this.dir(userId), { recursive: true, force: true });
    return blank();
  }

  /** `to` is international digits without +. */
  async send(userId: string, to: string, text: string, file?: { filename: string; mime: string; data: Buffer } | null, key?: string): Promise<{ messageId: string }> {
    const s = this.sessions.get(userId);
    if (!s || s.link.state !== 'connected') throw new WaWebError('Your WhatsApp is not connected. Reconnect it on the HR Outreach page.', true);
    const done = key ? s.sent.get(key) : undefined; if (done) return { messageId: done };
    let jid: string;
    try {
      const [hit] = (await s.sock.onWhatsApp(to)) ?? [];
      if (!hit?.exists) throw new WaWebError('This number is not on WhatsApp.');
      jid = hit.jid;
      const msg = file ? { document: file.data, mimetype: file.mime, fileName: file.filename, caption: text } : { text };
      const out = await s.sock.sendMessage(jid, msg);
      const id = out?.key?.id; if (!id) throw new WaWebError('WhatsApp did not confirm the message.');
      if (key) s.sent.set(key, String(id));
      return { messageId: String(id) };
    } catch (e: any) {
      if (e instanceof WaWebError) throw e;
      throw new WaWebError(`WhatsApp could not send: ${String(e?.message ?? e).slice(0, 140)}`);
    }
  }
}
