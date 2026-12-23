import { config } from 'dotenv';
import { resolve } from 'node:path';
import { parseKeys } from '../ai/key-pool';

// The API is started from apps/api, but a single .env at the repo root is the normal layout.
// Earlier files win, so apps/api/.env can override the root one.
const ENV_FILES = [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env'), resolve(__dirname, '../../../../.env')];
const FOUND_ENV_FILES: string[] = [];
for (const f of ENV_FILES) if (config({ path: f }).parsed) FOUND_ENV_FILES.push(f);

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export const env = {
  get port() { return Number(process.env.PORT ?? 4000); },
  /** Public web address, cleaned: first value of a list, quotes/spaces/newlines removed, scheme added, no path or trailing slash.
   *  A malformed WEB_URL used to make the Google sign-in redirect invalid (ERR_INVALID_REDIRECT). */
  get webUrl() {
    const raw = (process.env.WEB_URL ?? '').split(/[,\s;]+/).map((x) => x.replace(/^["']+|["']+$/g, '').trim()).find(Boolean) ?? '';
    if (!raw) return 'http://localhost:3000';
    try { return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin; } catch { return 'http://localhost:3000'; }
  },
  get mongoUri() { return req('MONGODB_URI'); },
  get authSecret() {
    const s = req('AUTH_SECRET');
    if (s === 'change-me' && process.env.NODE_ENV === 'production') throw new Error('Set a real AUTH_SECRET');
    return s;
  },
  get tokenKey() { return req('TOKEN_ENCRYPTION_KEY'); },
  /** One or many keys: GEMINI_API_KEY=key1,key2,key3 (also GEMINI_API_KEYS and GOOGLE_API_KEY). */
  get geminiKeys() { return parseKeys(process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEYS, process.env.GOOGLE_API_KEY); },
  get geminiKey() { return this.geminiKeys[0] ?? ''; },
  get geminiVisionModel() { return (process.env.GEMINI_VISION_MODEL ?? 'gemini-flash-lite-latest').trim(); },
  get geminiDefaultModel() { return (process.env.GEMINI_MODEL ?? 'gemini-flash-latest').trim(); },
  /**
   * A Gemini key switches AI on. The old .env.example shipped AI_PROVIDER=mock, so "mock" must not override a key;
   * use AI_PROVIDER=off to force the offline demo even when a key exists.
   */
  get aiProvider() { return process.env.AI_PROVIDER === 'off' ? 'mock' : (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) ? 'gemini' : 'mock'; },
  get envFilesLoaded() { return FOUND_ENV_FILES; },
  get autoRunEnabled() { return (process.env.AGENT_AUTORUN ?? 'true') !== 'false'; },
  /** Emails the HR-outreach feature may send per user per 24 hours (Gmail's own cap is far higher; this keeps outreach polite). */
  get outreachDailyLimit() { return Math.max(1, Math.min(400, Number(process.env.OUTREACH_DAILY_LIMIT ?? 200) || 200)); },
  get googleClientId() { return process.env.GOOGLE_CLIENT_ID ?? ''; },
  get googleClientSecret() { return process.env.GOOGLE_CLIENT_SECRET ?? ''; },
  get gmailRedirectUri() { return (process.env.GMAIL_REDIRECT_URI ?? '').trim().replace(/^["']+|["']+$/g, '') || `http://localhost:${process.env.PORT ?? 4000}/api/v1/integrations/gmail/callback`; },
  /** Optional free keys from developer.adzuna.com. Adds India-wide listings. */
  /** Himalayas API key (optional, raises the rate limit). Accepts HIMALAYAS_API_KEY, or the name "Himalayas". */
  /** Optional Jobicy Commercial API key: makes each listing's link the employer's own application page. Any of these names works. */
  get jobicyKey() { return (process.env.JOBICY_API_KEY ?? process.env.JOBICY_KEY ?? process.env.JOBICY_TOKEN ?? process.env.JOBICY ?? process.env.Jobicy ?? '').trim().replace(/^["']+|["']+$/g, '').replace(/^Bearer\s+/i, ''); },
  get himalayasKey() { return (process.env.HIMALAYAS_API_KEY ?? process.env.Himalayas ?? process.env.HIMALAYAS ?? '').trim(); },
  get adzunaId() { return (process.env.ADZUNA_APP_ID ?? '').trim(); },
  get adzunaKey() { return (process.env.ADZUNA_APP_KEY ?? '').trim(); },
  get adzunaConfigured() { return !!(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY); },
  get gmailConfigured() { return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET); },
  get superAdminEmail() { return (process.env.SUPER_ADMIN_EMAIL ?? '').trim().toLowerCase(); },
  get superAdminPassword() { return process.env.SUPER_ADMIN_PASSWORD ?? ''; },
  get superAdminName() { return (process.env.SUPER_ADMIN_NAME ?? 'Super Admin').trim() || 'Super Admin'; },
  /** WhatsApp Business Cloud API (Meta). Several common variable names are accepted. */
  get waToken() { return (process.env.WHATSAPP_ACCESS_TOKEN ?? process.env.WHATSAPP_TOKEN ?? '').trim(); },
  get waPhoneId() { return (process.env.WHATSAPP_PHONE_NUMBER_ID ?? process.env.WHATSAPP_PHONE_ID ?? '').trim(); },
  get waVersion() { return (process.env.WHATSAPP_API_VERSION ?? 'v21.0').trim(); },
  /** An approved message template lets you start a chat with people who have not messaged you (required by WhatsApp). */
  get waTemplate() { return (process.env.WHATSAPP_TEMPLATE_NAME ?? '').trim(); },
  get waTemplateLang() { return (process.env.WHATSAPP_TEMPLATE_LANG ?? 'en').trim(); },
  get waTemplateDocHeader() { return (process.env.WHATSAPP_TEMPLATE_HEADER_DOCUMENT ?? 'true') !== 'false'; },
  get waTemplateParams() { return Math.max(0, Math.min(6, Number(process.env.WHATSAPP_TEMPLATE_PARAMS ?? 3) || 0)); },
  get waDefaultCc() { return (process.env.WHATSAPP_DEFAULT_COUNTRY_CODE ?? '91').replace(/\D/g, '') || '91'; },
  /** Unofficial gateway (e.g. https://whatsaapapi.nearmeteacher.in/api). When set it is used instead of Meta's API. */
  get waGatewayUrl() { return (process.env.WHATSAPP_BASE_URL ?? '').trim().replace(/\/+$/, ''); },
  get waGatewayKey() { return (process.env.WHATSAPP_API_KEY ?? '').trim(); },
  get waGatewayOn() { return !!(this.waGatewayUrl && this.waGatewayKey); },
  get waConnectedPhone() { return (process.env.WHATSAPP_CONNECTED_PHONE ?? '').trim(); },
  get waChannel() { return (process.env.WHATSAPP_CHANNEL_NAME ?? '').trim(); },
  /** Header that carries the gateway key (default x-api-key; "bearer" sends Authorization: Bearer). Both are tried automatically. */
  get waAuthHeader() { return (process.env.WHATSAPP_AUTH_HEADER ?? 'x-api-key').trim().toLowerCase(); },
  /** Where QR-linked WhatsApp logins are saved. Keep it private and persistent. */
  get waSessionDir() { return (process.env.WHATSAPP_SESSION_DIR ?? '.wa-sessions').trim() || '.wa-sessions'; },
  get waConfigured() { return this.waGatewayOn || !!(this.waToken && this.waPhoneId); },
  get mailProvider() { return process.env.MAIL_PROVIDER ?? 'mock'; },
};
