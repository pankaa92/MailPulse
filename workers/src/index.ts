interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
  all<T = unknown>(): Promise<{ results: T[] }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

interface AssetsFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  ASSETS?: AssetsFetcher;
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  ALLOWED_EXTENSION_IDS?: string;
  FIREBASE_PROJECT_ID: string;
  MAILPULSE_TOKEN_PEPPER?: string;
}

interface AuthUser {
  uid: string;
  email: string;
  displayName?: string;
  emailVerified: boolean;
}

const VALID_PROVIDERS = new Set(['gmail', 'outlook', 'yahoo']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TRANSPARENT_PIXEL_BYTES = Uint8Array.from(
  atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'),
  (c) => c.charCodeAt(0),
);

let cachedJwks: { keys: Array<JsonWebKey & { kid?: string }>; expiresAt: number } | null = null;

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashTrackingToken(rawToken: string, pepper?: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(rawToken);
  if (pepper && pepper.length > 0) {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(pepper),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sig = await crypto.subtle.sign('HMAC', key, data);
    return toHex(sig);
  }
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function isValidTokenFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,128}$/.test(token);
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const parts = ipv4Match.slice(1).map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  }

  if (lower.includes(':')) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
  }

  return false;
}

function sanitizeDestinationUrl(raw: string): string | null {
  try {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 2048) return null;
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractUaFamily(ua: string): string {
  if (!ua) return 'Unknown Client';
  if (ua.includes('Edg/')) return 'Microsoft Edge';
  if (ua.includes('Chrome/')) return 'Chrome';
  if (ua.includes('Firefox/')) return 'Firefox';
  if (ua.includes('Safari/') && !ua.includes('Chrome/')) return 'Safari';
  if (ua.includes('Thunderbird')) return 'Thunderbird';
  if (ua.includes('Outlook')) return 'Outlook Client';
  return 'Web / Mail Client';
}

function classifyPixelRequest(ua: string, sentAtIso: string): {
  classification: 'estimated_human_signal' | 'possible_proxy_or_prefetch';
  userAgentFamily: string;
  proxyProvider: string | null;
} {
  const trimmed = (ua || '').trim();
  const sentAtMs = Date.parse(sentAtIso);
  const now = Date.now();

  if (trimmed.includes('GoogleImageProxy') || trimmed.includes('ggpht.com')) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Google Image Proxy',
      proxyProvider: 'Google Image Proxy',
    };
  }
  if (trimmed.includes('YahooMailProxy')) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Yahoo Mail Proxy',
      proxyProvider: 'Yahoo Mail Proxy',
    };
  }
  if (
    /Proofpoint|Mimecast|Barracuda|Defender|SafeLinks|BingPreview|HeadlessChrome|curl\/|python-requests|Go-http-client|bot|crawler|spider/i.test(
      trimmed,
    )
  ) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Automated Fetcher / Scanner',
      proxyProvider: 'Security Scanner or Link Prefetch',
    };
  }
  if (
    trimmed === 'Mozilla/5.0' ||
    (trimmed.includes('AppleWebKit') &&
      !trimmed.includes('Chrome') &&
      !trimmed.includes('Safari') &&
      !trimmed.includes('Firefox'))
  ) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Apple Privacy Proxy',
      proxyProvider: 'Apple Mail Privacy Protection',
    };
  }
  if (Number.isFinite(sentAtMs) && now - sentAtMs >= 0 && now - sentAtMs < 2000) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: extractUaFamily(trimmed),
      proxyProvider: 'Immediate Send-Time Fetch',
    };
  }

  return {
    classification: 'estimated_human_signal',
    userAgentFamily: extractUaFamily(trimmed),
    proxyProvider: null,
  };
}

function classifyClickRequest(ua: string, sentAtIso: string): {
  classification: 'estimated_human_signal' | 'security_scanner_suspected';
  userAgentFamily: string;
  proxyProvider: string | null;
} {
  const trimmed = (ua || '').trim();
  const sentAtMs = Date.parse(sentAtIso);
  const now = Date.now();

  if (
    /Proofpoint|Mimecast|Barracuda|Defender|SafeLinks|UrlScan|VirusTotal|HeadlessChrome|curl\/|python-requests|Go-http-client|bot|crawler|spider|facebookexternalhit|Slackbot/i.test(
      trimmed,
    )
  ) {
    return {
      classification: 'security_scanner_suspected',
      userAgentFamily: 'Security Link Scanner',
      proxyProvider: 'Automated URL Scanner',
    };
  }
  if (Number.isFinite(sentAtMs) && now - sentAtMs >= 0 && now - sentAtMs < 1500) {
    return {
      classification: 'security_scanner_suspected',
      userAgentFamily: extractUaFamily(trimmed),
      proxyProvider: 'Immediate Pre-Delivery Link Check',
    };
  }

  return {
    classification: 'estimated_human_signal',
    userAgentFamily: extractUaFamily(trimmed),
    proxyProvider: null,
  };
}

function isWithinQuietHours(settings: {
  quiet_hours_enabled: number;
  quiet_hours_start: string;
  quiet_hours_end: string;
}): boolean {
  if (!settings.quiet_hours_enabled) return false;
  const now = new Date();
  const currentMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const [startH, startM] = settings.quiet_hours_start.split(':').map(Number);
  const [endH, endM] = settings.quiet_hours_end.split(':').map(Number);
  const startTotal = startH * 60 + startM;
  const endTotal = endH * 60 + endM;
  if (startTotal <= endTotal) {
    return currentMinutes >= startTotal && currentMinutes < endTotal;
  }
  return currentMinutes >= startTotal || currentMinutes < endTotal;
}

function decodeBase64UrlToString(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return atob(padded);
}

function decodeBase64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const binary = decodeBase64UrlToString(input);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getFirebaseJwks(): Promise<Array<JsonWebKey & { kid?: string }>> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }

  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  );
  if (!res.ok) {
    return cachedJwks?.keys || [];
  }

  const data = (await res.json()) as { keys: Array<JsonWebKey & { kid?: string }> };
  cachedJwks = {
    keys: data.keys || [],
    expiresAt: Date.now() + 5 * 60_000,
  };
  return cachedJwks.keys;
}

async function verifyFirebaseJwt(authHeader: string | null, projectId: string): Promise<AuthUser | null> {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(decodeBase64UrlToString(parts[0])) as { kid?: string; alg?: string };
    const payload = JSON.parse(decodeBase64UrlToString(parts[1])) as {
      aud?: string;
      iss?: string;
      sub?: string;
      email?: string;
      name?: string;
      email_verified?: boolean;
      exp?: number;
      iat?: number;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      header.alg !== 'RS256' ||
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      !payload.sub ||
      !payload.email ||
      !payload.exp ||
      payload.exp < nowSec
    ) {
      return null;
    }

    const keys = await getFirebaseJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const sigBytes = decodeBase64UrlToBytes(parts[2]);
    const dataBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, dataBytes);
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email.split('@')[0],
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin) return {};

  const requestUrl = new URL(request.url);
  const configuredOrigins = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const appUrl = env.APP_URL ? env.APP_URL.trim().replace(/\/+$/, '') : '';
  const allowedExtensionIds = (env.ALLOWED_EXTENSION_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  const isAllowed =
    origin === requestUrl.origin ||
    origin === 'http://localhost:3000' ||
    origin === 'http://127.0.0.1:3000' ||
    (appUrl && origin === appUrl) ||
    configuredOrigins.includes(origin) ||
    origin.endsWith('.pages.dev') ||
    origin.endsWith('.workers.dev') ||
    origin.endsWith('.run.app') ||
    (origin.startsWith('chrome-extension://') &&
      (allowedExtensionIds.length === 0 || allowedExtensionIds.some((id) => origin === `chrome-extension://${id}`)));

  if (!isAllowed) return {};

  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  };
}

function jsonResponse(
  body: unknown,
  init: { status?: number; corsHeaders?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'application/json',
      ...(init.corsHeaders || {}),
    },
  });
}

async function ensureUserRecord(env: Env, user: AuthUser): Promise<void> {
  const now = new Date().toISOString();
  const existing = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(user.uid).first<{ id: string }>();

  if (!existing) {
    const byEmail = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(user.email)
      .first<{ id: string }>();
    if (byEmail && byEmail.id !== user.uid) {
      await env.DB.prepare('UPDATE users SET email = ? WHERE id = ?')
        .bind(`${byEmail.id}@migrated.invalid`, byEmail.id)
        .run();
    }

    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at)
       VALUES (?, ?, ?, 'starter', 1, ?, ?)`,
    )
      .bind(user.uid, user.email, user.displayName || user.email.split('@')[0], now, now)
      .run();
  } else {
    await env.DB.prepare(
      `UPDATE users
       SET email = ?, display_name = COALESCE(NULLIF(?, ''), display_name), updated_at = ?
       WHERE id = ?`,
    )
      .bind(user.email, user.displayName || '', now, user.uid)
      .run();
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO user_preferences (
         user_id, global_tracking_enabled, default_compose_tracking,
         gmail_enabled, outlook_enabled, yahoo_enabled,
         track_links_by_default, retention_days, updated_at
       ) VALUES (?, 1, 0, 1, 1, 1, 1, 90, ?)`,
    ).bind(user.uid, now),
    env.DB.prepare(
      `INSERT OR IGNORE INTO notification_settings (
         user_id, open_notifications, click_notifications, issue_notifications,
         quiet_hours_enabled, quiet_hours_start, quiet_hours_end, sound_enabled, updated_at
       ) VALUES (?, 1, 1, 1, 0, '22:00', '07:00', 1, ?)`,
    ).bind(user.uid, now),
  ]);
}

async function createNotificationIfAllowed(
  env: Env,
  params: {
    userId: string;
    emailId: string;
    eventType: 'open_signal' | 'link_click' | 'tracking_issue';
    title: string;
    message: string;
    dedupeKey?: string;
  },
): Promise<void> {
  const settings = await env.DB.prepare('SELECT * FROM notification_settings WHERE user_id = ?')
    .bind(params.userId)
    .first<{
      open_notifications: number;
      click_notifications: number;
      issue_notifications: number;
      quiet_hours_enabled: number;
      quiet_hours_start: string;
      quiet_hours_end: string;
    }>();

  if (settings) {
    if (params.eventType === 'open_signal' && !settings.open_notifications) return;
    if (params.eventType === 'link_click' && !settings.click_notifications) return;
    if (params.eventType === 'tracking_issue' && !settings.issue_notifications) return;
    if (isWithinQuietHours(settings)) return;
  }

  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, email_id, event_type, title, message, dedupe_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        `notif_${crypto.randomUUID()}`,
        params.userId,
        params.emailId,
        params.eventType,
        params.title,
        params.message,
        params.dedupeKey || null,
        now,
      )
      .run();
  } catch {
    // Deduplication index suppresses duplicate notifications
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // Serve static frontend assets for non-API requests if [assets] binding is configured
    if (!path.startsWith('/api/')) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response('Not found', { status: 404 });
    }

    const isPublicTracking = path.startsWith('/api/track/') || path.startsWith('/api/click/');
    const corsHeaders = isPublicTracking ? {} : getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === 'GET' && path === '/api/health') {
      return jsonResponse(
        { ok: true, service: 'mailpulse-api', runtime: 'cloudflare-workers', timestamp: new Date().toISOString() },
        { corsHeaders },
      );
    }

    // -------------------------------------------------------------------------
    // Public Tracking Pixel: GET /api/track/:token
    // -------------------------------------------------------------------------
    if (request.method === 'GET' && path.startsWith('/api/track/')) {
      const token = path.slice('/api/track/'.length);
      const pixelHeaders = {
        'Content-Type': 'image/gif',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        Pragma: 'no-cache',
        Expires: '0',
        'X-Content-Type-Options': 'nosniff',
      };

      if (!isValidTokenFormat(token)) {
        return new Response(TRANSPARENT_PIXEL_BYTES, { status: 200, headers: pixelHeaders });
      }

      const tokenHash = await hashTrackingToken(token, env.MAILPULSE_TOKEN_PEPPER);
      const row = await env.DB.prepare(
        `SELECT
           tt.email_id,
           tt.recipient_id,
           tt.revoked_at,
           te.user_id,
           te.subject,
           te.sent_at,
           te.tracking_enabled,
           te.status AS email_status,
           te.revoked_at AS email_revoked_at,
           r.recipient_email
         FROM tracking_tokens tt
         JOIN tracked_emails te ON te.id = tt.email_id
         JOIN recipients r ON r.id = tt.recipient_id
         WHERE tt.token_hash = ? AND tt.token_type = 'pixel'`,
      )
        .bind(tokenHash)
        .first<{
          email_id: string;
          recipient_id: string;
          revoked_at: string | null;
          user_id: string;
          subject: string;
          sent_at: string;
          tracking_enabled: number;
          email_status: string;
          email_revoked_at: string | null;
          recipient_email: string;
        }>();

      if (row && !row.revoked_at && !row.email_revoked_at && row.tracking_enabled) {
        const now = new Date().toISOString();
        const ua = request.headers.get('user-agent') || '';
        const classified = classifyPixelRequest(ua, row.sent_at);
        const isAuto = classified.classification !== 'estimated_human_signal' ? 1 : 0;

        const statements: D1PreparedStatement[] = [
          env.DB.prepare(
            `INSERT INTO tracking_events (
               id, email_id, recipient_id, link_id, event_type, event_timestamp,
               event_classification, user_agent_family, proxy_provider, created_at
             ) VALUES (?, ?, ?, NULL, 'pixel_request', ?, ?, ?, ?, ?)`,
          ).bind(
            `evt_${crypto.randomUUID()}`,
            row.email_id,
            row.recipient_id,
            now,
            classified.classification,
            classified.userAgentFamily,
            classified.proxyProvider,
            now,
          ),
          env.DB.prepare(
            `UPDATE recipients
             SET first_open_at = COALESCE(first_open_at, ?),
                 last_open_at = ?,
                 raw_image_requests = raw_image_requests + 1,
                 automated_requests = automated_requests + ?,
                 estimated_human_opens = estimated_human_opens + ?
             WHERE id = ?`,
          ).bind(now, now, isAuto, isAuto ? 0 : 1, row.recipient_id),
        ];

        if (row.email_status === 'Sent' || row.email_status === 'No Open Signal') {
          statements.push(
            env.DB.prepare(`UPDATE tracked_emails SET status = 'Open Signal Detected' WHERE id = ?`).bind(
              row.email_id,
            ),
          );
        }

        await env.DB.batch(statements);

        await createNotificationIfAllowed(env, {
          userId: row.user_id,
          emailId: row.email_id,
          eventType: 'open_signal',
          title: 'Open Signal Detected',
          message: `MailPulse: An open signal was detected for "${row.subject}" (${row.recipient_email}).`,
          dedupeKey: `open:${row.email_id}:${row.recipient_id}`,
        });
      }

      return new Response(TRANSPARENT_PIXEL_BYTES, { status: 200, headers: pixelHeaders });
    }

    // -------------------------------------------------------------------------
    // Public Link Redirect: GET /api/click/:token
    // -------------------------------------------------------------------------
    if (request.method === 'GET' && path.startsWith('/api/click/')) {
      const token = path.slice('/api/click/'.length);
      if (!isValidTokenFormat(token)) {
        return new Response('Invalid tracking link', { status: 400 });
      }

      const tokenHash = await hashTrackingToken(token, env.MAILPULSE_TOKEN_PEPPER);
      const link = await env.DB.prepare(
        `SELECT
           tl.id AS link_id,
           tl.email_id,
           tl.recipient_id,
           tl.original_url,
           tl.revoked_at,
           te.user_id,
           te.subject,
           te.sent_at,
           te.tracking_enabled,
           te.revoked_at AS email_revoked_at,
           r.recipient_email
         FROM tracking_links tl
         JOIN tracked_emails te ON te.id = tl.email_id
         JOIN recipients r ON r.id = tl.recipient_id
         WHERE tl.token_hash = ?`,
      )
        .bind(tokenHash)
        .first<{
          link_id: string;
          email_id: string;
          recipient_id: string;
          original_url: string;
          revoked_at: string | null;
          user_id: string;
          subject: string;
          sent_at: string;
          tracking_enabled: number;
          email_revoked_at: string | null;
          recipient_email: string;
        }>();

      if (!link) {
        return new Response('Tracking link not found', { status: 404 });
      }

      const safeUrl = sanitizeDestinationUrl(link.original_url);
      if (!safeUrl) {
        return new Response('Destination URL rejected by security policy', { status: 400 });
      }

      if (!link.revoked_at && !link.email_revoked_at && link.tracking_enabled) {
        const now = new Date().toISOString();
        const classified = classifyClickRequest(request.headers.get('user-agent') || '', link.sent_at);

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO tracking_events (
               id, email_id, recipient_id, link_id, event_type, event_timestamp,
               event_classification, user_agent_family, proxy_provider, created_at
             ) VALUES (?, ?, ?, ?, 'link_click', ?, ?, ?, ?, ?)`,
          ).bind(
            `evt_${crypto.randomUUID()}`,
            link.email_id,
            link.recipient_id,
            link.link_id,
            now,
            classified.classification,
            classified.userAgentFamily,
            classified.proxyProvider,
            now,
          ),
          env.DB.prepare(`UPDATE tracking_links SET click_count = click_count + 1 WHERE id = ?`).bind(link.link_id),
          env.DB.prepare(`UPDATE recipients SET click_count = click_count + 1 WHERE id = ?`).bind(link.recipient_id),
          env.DB.prepare(`UPDATE tracked_emails SET status = 'Link Clicked' WHERE id = ?`).bind(link.email_id),
        ]);

        await createNotificationIfAllowed(env, {
          userId: link.user_id,
          emailId: link.email_id,
          eventType: 'link_click',
          title: 'Tracked Link Clicked',
          message: `MailPulse: ${link.recipient_email} triggered a tracked link in "${link.subject}".`,
          dedupeKey: `click:${link.link_id}:${Math.floor(Date.now() / 60_000)}`,
        });
      }

      return Response.redirect(safeUrl, 302);
    }

    // -------------------------------------------------------------------------
    // Authenticated API Routes
    // -------------------------------------------------------------------------
    const authUser = await verifyFirebaseJwt(request.headers.get('authorization'), env.FIREBASE_PROJECT_ID);
    if (!authUser) {
      return jsonResponse({ error: 'Unauthorized' }, { status: 401, corsHeaders });
    }

    // POST /api/auth/verify
    if (request.method === 'POST' && path === '/api/auth/verify') {
      await ensureUserRecord(env, authUser);
      const profile = await env.DB.prepare(
        'SELECT id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at FROM users WHERE id = ?',
      )
        .bind(authUser.uid)
        .first();
      return jsonResponse({ verified: true, emailVerified: authUser.emailVerified, user: profile }, { corsHeaders });
    }

    // GET /api/extension/download
    if (request.method === 'GET' && path === '/api/extension/download') {
      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(new Request(new URL('/mailpulse-chrome-extension.zip', request.url)));
        if (assetRes.ok) {
          return new Response(assetRes.body, {
            status: 200,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': 'attachment; filename="mailpulse-chrome-extension.zip"',
              ...corsHeaders,
            },
          });
        }
      }
      return jsonResponse(
        { error: 'Extension zip is not available in worker assets.' },
        { status: 404, corsHeaders },
      );
    }

    // POST /api/emails
    if (request.method === 'POST' && path === '/api/emails') {
      await ensureUserRecord(env, authUser);
      const body = (await request.json().catch(() => ({}))) as {
        provider?: string;
        subject?: string;
        recipients?: string[];
        links?: string[];
        trackingEnabled?: boolean;
        sentAt?: string;
      };

      const provider = String(body.provider || '').toLowerCase();
      if (!VALID_PROVIDERS.has(provider)) {
        return jsonResponse(
          { error: 'Invalid provider. Expected gmail, outlook, or yahoo.' },
          { status: 400, corsHeaders },
        );
      }

      const subject = String(body.subject || '').trim().slice(0, 300);
      if (!subject) {
        return jsonResponse({ error: 'Email subject is required.' }, { status: 400, corsHeaders });
      }

      const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
      const recipients = Array.from(
        new Set(
          rawRecipients
            .map((item) => String(item || '').trim().toLowerCase())
            .filter((email) => EMAIL_REGEX.test(email) && email.length <= 254),
        ),
      ).slice(0, 50);

      if (recipients.length === 0) {
        return jsonResponse(
          { error: 'At least one valid recipient email address is required.' },
          { status: 400, corsHeaders },
        );
      }

      if (body.trackingEnabled === false) {
        return jsonResponse(
          { error: 'Tracking must be enabled before creating a tracking record.' },
          { status: 400, corsHeaders },
        );
      }

      const rawLinks = Array.isArray(body.links) ? body.links : [];
      const validLinks = Array.from(
        new Set(
          rawLinks
            .map((u) => sanitizeDestinationUrl(String(u || '')))
            .filter((u): u is string => u !== null),
        ),
      ).slice(0, 50);

      const emailId = `eml_${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const sentAt =
        body.sentAt && !Number.isNaN(Date.parse(body.sentAt)) ? new Date(body.sentAt).toISOString() : now;
      const baseUrl = url.origin.replace(/\/+$/, '');

      const statements: D1PreparedStatement[] = [
        env.DB.prepare(
          `INSERT INTO tracked_emails (id, user_id, provider, subject, sent_at, tracking_enabled, status, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 'Sent', ?)`,
        ).bind(emailId, authUser.uid, provider, subject, sentAt, now),
      ];

      const recipientOutputs: Array<{
        recipientId: string;
        recipientEmail: string;
        pixelToken: string;
        pixelUrl: string;
        links: Array<{ linkId: string; originalUrl: string; clickToken: string; clickUrl: string }>;
      }> = [];

      for (const recipientEmail of recipients) {
        const recipientId = `rcp_${crypto.randomUUID()}`;
        const pixelToken = generateToken();
        const pixelHash = await hashTrackingToken(pixelToken, env.MAILPULSE_TOKEN_PEPPER);

        statements.push(
          env.DB.prepare(
            `INSERT INTO recipients (id, email_id, recipient_email, created_at) VALUES (?, ?, ?, ?)`,
          ).bind(recipientId, emailId, recipientEmail, now),
          env.DB.prepare(
            `INSERT INTO tracking_tokens (id, email_id, recipient_id, token_hash, token_type, created_at)
             VALUES (?, ?, ?, ?, 'pixel', ?)`,
          ).bind(`tok_${crypto.randomUUID()}`, emailId, recipientId, pixelHash, now),
        );

        const linkResults: Array<{
          linkId: string;
          originalUrl: string;
          clickToken: string;
          clickUrl: string;
        }> = [];

        for (const originalUrl of validLinks) {
          const linkId = `lnk_${crypto.randomUUID()}`;
          const clickToken = generateToken();
          const clickHash = await hashTrackingToken(clickToken, env.MAILPULSE_TOKEN_PEPPER);

          statements.push(
            env.DB.prepare(
              `INSERT INTO tracking_links (id, email_id, recipient_id, original_url, token_hash, created_at)
               VALUES (?, ?, ?, ?, ?, ?)`,
            ).bind(linkId, emailId, recipientId, originalUrl, clickHash, now),
          );

          linkResults.push({
            linkId,
            originalUrl,
            clickToken,
            clickUrl: `${baseUrl}/api/click/${clickToken}`,
          });
        }

        recipientOutputs.push({
          recipientId,
          recipientEmail,
          pixelToken,
          pixelUrl: `${baseUrl}/api/track/${pixelToken}`,
          links: linkResults,
        });
      }

      await env.DB.batch(statements);

      return jsonResponse(
        {
          email: {
            id: emailId,
            provider,
            subject,
            sentAt,
            status: 'Sent',
            trackingEnabled: true,
          },
          recipients: recipientOutputs,
        },
        { status: 201, corsHeaders },
      );
    }

    // GET /api/emails
    if (request.method === 'GET' && path === '/api/emails') {
      await ensureUserRecord(env, authUser);

      const provider = (url.searchParams.get('provider') || '').toLowerCase();
      const status = url.searchParams.get('status') || '';
      const search = (url.searchParams.get('search') || '').trim().toLowerCase();
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') || 90)));
      const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

      const [emailsRes, recipientsRes] = await Promise.all([
        env.DB.prepare(
          `SELECT
             te.id,
             te.provider,
             te.subject,
             te.sent_at,
             te.tracking_enabled,
             te.status,
             te.revoked_at,
             te.created_at,
             GROUP_CONCAT(r.recipient_email, ', ') AS recipients_csv,
             MIN(r.first_open_at) AS first_open_at,
             MAX(r.last_open_at) AS last_open_at,
             COALESCE(SUM(r.raw_image_requests), 0) AS raw_image_requests,
             COALESCE(SUM(r.automated_requests), 0) AS automated_requests,
             COALESCE(SUM(r.estimated_human_opens), 0) AS estimated_human_opens,
             COALESCE(SUM(r.click_count), 0) AS click_events,
             COALESCE(SUM(CASE WHEN r.read_receipt_confirmed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS delivery_confirmed_count
           FROM tracked_emails te
           LEFT JOIN recipients r ON r.email_id = te.id
           WHERE te.user_id = ? AND te.sent_at >= ?
           GROUP BY te.id
           ORDER BY te.sent_at DESC
           LIMIT 250`,
        )
          .bind(authUser.uid, cutoffIso)
          .all<{
            id: string;
            provider: string;
            subject: string;
            sent_at: string;
            tracking_enabled: number;
            status: string;
            revoked_at: string | null;
            created_at: string;
            recipients_csv: string | null;
            first_open_at: string | null;
            last_open_at: string | null;
            raw_image_requests: number;
            automated_requests: number;
            estimated_human_opens: number;
            click_events: number;
            delivery_confirmed_count: number;
          }>(),
        env.DB.prepare(
          `SELECT
             r.*,
             (
               SELECT MAX(ev.event_timestamp)
               FROM tracking_events ev
               WHERE ev.recipient_id = r.id AND ev.event_type = 'bounce'
             ) AS bounced_at,
             (
               SELECT ev.proxy_provider
               FROM tracking_events ev
               WHERE ev.recipient_id = r.id AND ev.event_type = 'read_receipt'
               ORDER BY ev.event_timestamp DESC
               LIMIT 1
             ) AS delivery_source
           FROM recipients r
           JOIN tracked_emails te ON te.id = r.email_id
           WHERE te.user_id = ? AND te.sent_at >= ?
           ORDER BY r.created_at ASC`,
        )
          .bind(authUser.uid, cutoffIso)
          .all<{
            id: string;
            email_id: string;
            recipient_email: string;
            first_open_at: string | null;
            last_open_at: string | null;
            raw_image_requests: number;
            automated_requests: number;
            estimated_human_opens: number;
            click_count: number;
            read_receipt_confirmed_at: string | null;
            bounced_at: string | null;
            delivery_source: string | null;
          }>(),
      ]);

      const recipientsByEmail = new Map<string, typeof recipientsRes.results>();
      for (const rec of recipientsRes.results) {
        const arr = recipientsByEmail.get(rec.email_id) || [];
        arr.push(rec);
        recipientsByEmail.set(rec.email_id, arr);
      }

      const enriched = emailsRes.results.map((row) => {
        const recipients = recipientsByEmail.get(row.id) || [];
        const bounceCount = recipients.filter((r) => Boolean(r.bounced_at)).length;
        const firstDeliverySource = recipients.find((r) => Boolean(r.delivery_source))?.delivery_source || null;
        return {
          ...row,
          bounce_count: bounceCount,
          delivery_source: firstDeliverySource,
          recipients,
        };
      });

      const filtered = enriched.filter((row) => {
        if (provider && provider !== 'all' && row.provider !== provider) return false;
        if (status && status !== 'all') {
          if (status === 'Delivery Confirmed') {
            if (
              row.delivery_confirmed_count === 0 ||
              row.raw_image_requests > 0 ||
              row.click_events > 0 ||
              Boolean(row.revoked_at) ||
              !row.tracking_enabled
            ) {
              return false;
            }
          } else if (status === 'Tracking Unavailable') {
            if (row.tracking_enabled && !row.revoked_at && row.status !== 'Tracking Unavailable') return false;
          } else if (row.status !== status) {
            return false;
          }
        }
        if (search) {
          const hay = `${row.subject} ${row.recipients_csv || ''} ${row.provider}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      return jsonResponse({ emails: filtered }, { corsHeaders });
    }

    // Email-specific actions: /api/emails/:id, /read-receipt, /delivery-confirm, /bounce, /revoke
    const emailReadReceiptMatch = /^\/api\/emails\/([^/]+)\/read-receipt$/.exec(path);
    if (request.method === 'POST' && emailReadReceiptMatch) {
      const emailId = decodeURIComponent(emailReadReceiptMatch[1]);
      const body = (await request.json().catch(() => ({}))) as { recipientId?: string; source?: string };
      const email = await env.DB.prepare('SELECT id FROM tracked_emails WHERE id = ? AND user_id = ?')
        .bind(emailId, authUser.uid)
        .first<{ id: string }>();
      if (!email) {
        return jsonResponse({ error: 'Tracked email not found' }, { status: 404, corsHeaders });
      }

      const recipient = body.recipientId
        ? await env.DB.prepare('SELECT id FROM recipients WHERE id = ? AND email_id = ?')
            .bind(String(body.recipientId), emailId)
            .first<{ id: string }>()
        : await env.DB.prepare('SELECT id FROM recipients WHERE email_id = ? ORDER BY created_at ASC LIMIT 1')
            .bind(emailId)
            .first<{ id: string }>();
      if (!recipient) {
        return jsonResponse({ error: 'No recipient found for email' }, { status: 404, corsHeaders });
      }

      const sourceLabel =
        typeof body.source === 'string' && body.source.trim()
          ? body.source.trim().slice(0, 120)
          : 'MDN / Explicit Receipt';
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO tracking_events (
             id, email_id, recipient_id, link_id, event_type, event_timestamp,
             event_classification, user_agent_family, proxy_provider, created_at
           ) VALUES (?, ?, ?, NULL, 'read_receipt', ?, 'explicit_read_receipt', 'MDN / Explicit Receipt', ?, ?)`,
        ).bind(`evt_${crypto.randomUUID()}`, emailId, recipient.id, now, sourceLabel, now),
        env.DB.prepare(
          `UPDATE recipients SET read_receipt_confirmed_at = COALESCE(read_receipt_confirmed_at, ?) WHERE id = ?`,
        ).bind(now, recipient.id),
      ]);

      return jsonResponse({ recorded: true, recipientId: recipient.id, source: sourceLabel, timestamp: now }, { corsHeaders });
    }

    const emailDeliveryConfirmMatch = /^\/api\/emails\/([^/]+)\/delivery-confirm$/.exec(path);
    if (request.method === 'POST' && emailDeliveryConfirmMatch) {
      const emailId = decodeURIComponent(emailDeliveryConfirmMatch[1]);
      const body = (await request.json().catch(() => ({}))) as { recipientId?: string; source?: string };
      const email = await env.DB.prepare('SELECT id FROM tracked_emails WHERE id = ? AND user_id = ?')
        .bind(emailId, authUser.uid)
        .first<{ id: string }>();
      if (!email) {
        return jsonResponse({ error: 'Tracked email not found' }, { status: 404, corsHeaders });
      }

      const recipient = body.recipientId
        ? await env.DB.prepare('SELECT id FROM recipients WHERE id = ? AND email_id = ?')
            .bind(String(body.recipientId), emailId)
            .first<{ id: string }>()
        : await env.DB.prepare('SELECT id FROM recipients WHERE email_id = ? ORDER BY created_at ASC LIMIT 1')
            .bind(emailId)
            .first<{ id: string }>();
      if (!recipient) {
        return jsonResponse({ error: 'No recipient found for email' }, { status: 404, corsHeaders });
      }

      const sourceLabel =
        typeof body.source === 'string' && body.source.trim()
          ? body.source.trim().slice(0, 120)
          : 'Delivery Status Notification (DSN)';
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO tracking_events (
             id, email_id, recipient_id, link_id, event_type, event_timestamp,
             event_classification, user_agent_family, proxy_provider, created_at
           ) VALUES (?, ?, ?, NULL, 'read_receipt', ?, 'explicit_read_receipt', 'Delivery Confirmation', ?, ?)`,
        ).bind(`evt_${crypto.randomUUID()}`, emailId, recipient.id, now, sourceLabel, now),
        env.DB.prepare(
          `UPDATE recipients SET read_receipt_confirmed_at = COALESCE(read_receipt_confirmed_at, ?) WHERE id = ?`,
        ).bind(now, recipient.id),
      ]);

      return jsonResponse({ confirmed: true, recipientId: recipient.id, source: sourceLabel, timestamp: now }, { corsHeaders });
    }

    const emailBounceMatch = /^\/api\/emails\/([^/]+)\/bounce$/.exec(path);
    if (request.method === 'POST' && emailBounceMatch) {
      const emailId = decodeURIComponent(emailBounceMatch[1]);
      const body = (await request.json().catch(() => ({}))) as { recipientId?: string; reason?: string };
      const email = await env.DB.prepare('SELECT id, subject FROM tracked_emails WHERE id = ? AND user_id = ?')
        .bind(emailId, authUser.uid)
        .first<{ id: string; subject: string }>();
      if (!email) {
        return jsonResponse({ error: 'Tracked email not found' }, { status: 404, corsHeaders });
      }

      const recipient = body.recipientId
        ? await env.DB.prepare('SELECT id, recipient_email FROM recipients WHERE id = ? AND email_id = ?')
            .bind(String(body.recipientId), emailId)
            .first<{ id: string; recipient_email: string }>()
        : await env.DB.prepare('SELECT id, recipient_email FROM recipients WHERE email_id = ? ORDER BY created_at ASC LIMIT 1')
            .bind(emailId)
            .first<{ id: string; recipient_email: string }>();
      if (!recipient) {
        return jsonResponse({ error: 'No recipient found for email' }, { status: 404, corsHeaders });
      }

      const reasonLabel =
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 120)
          : 'SMTP Bounce / Delivery Failure';
      const now = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO tracking_events (
           id, email_id, recipient_id, link_id, event_type, event_timestamp,
           event_classification, user_agent_family, proxy_provider, created_at
         ) VALUES (?, ?, ?, NULL, 'bounce', ?, 'delivery_failure', 'Mail Delivery Subsystem', ?, ?)`,
      )
        .bind(`evt_${crypto.randomUUID()}`, emailId, recipient.id, now, reasonLabel, now)
        .run();

      const counts = await env.DB.prepare(
        `SELECT
           COUNT(*) AS total_recipients,
           SUM(CASE WHEN EXISTS (
             SELECT 1 FROM tracking_events ev WHERE ev.recipient_id = r.id AND ev.event_type = 'bounce'
           ) THEN 1 ELSE 0 END) AS bounced_recipients
         FROM recipients r
         WHERE r.email_id = ?`,
      )
        .bind(emailId)
        .first<{ total_recipients: number; bounced_recipients: number }>();

      if (counts && counts.total_recipients > 0 && counts.bounced_recipients >= counts.total_recipients) {
        await env.DB.prepare(`UPDATE tracked_emails SET status = 'Bounced' WHERE id = ?`).bind(emailId).run();
      }

      await createNotificationIfAllowed(env, {
        userId: authUser.uid,
        emailId,
        eventType: 'tracking_issue',
        title: 'Delivery Bounce Recorded',
        message: `MailPulse: Delivery failure recorded for ${recipient.recipient_email} on "${email.subject}".`,
        dedupeKey: `bounce:${emailId}:${recipient.id}`,
      });

      return jsonResponse({ bounced: true, recipientId: recipient.id, reason: reasonLabel, timestamp: now }, { corsHeaders });
    }

    const emailRevokeMatch = /^\/api\/emails\/([^/]+)\/revoke$/.exec(path);
    if (request.method === 'POST' && emailRevokeMatch) {
      const emailId = decodeURIComponent(emailRevokeMatch[1]);
      const email = await env.DB.prepare('SELECT id FROM tracked_emails WHERE id = ? AND user_id = ?')
        .bind(emailId, authUser.uid)
        .first<{ id: string }>();
      if (!email) {
        return jsonResponse({ error: 'Tracked email not found' }, { status: 404, corsHeaders });
      }

      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(`UPDATE tracked_emails SET tracking_enabled = 0, revoked_at = ? WHERE id = ?`).bind(
          now,
          emailId,
        ),
        env.DB.prepare(`UPDATE tracking_tokens SET revoked_at = ? WHERE email_id = ?`).bind(now, emailId),
        env.DB.prepare(`UPDATE tracking_links SET revoked_at = ? WHERE email_id = ?`).bind(now, emailId),
      ]);

      return jsonResponse({ revoked: true, revokedAt: now }, { corsHeaders });
    }

    const emailByIdMatch = /^\/api\/emails\/([^/]+)$/.exec(path);
    if (emailByIdMatch) {
      const emailId = decodeURIComponent(emailByIdMatch[1]);

      if (request.method === 'GET') {
        const email = await env.DB.prepare('SELECT * FROM tracked_emails WHERE id = ? AND user_id = ?')
          .bind(emailId, authUser.uid)
          .first();
        if (!email) {
          return jsonResponse({ error: 'Tracked email not found' }, { status: 404, corsHeaders });
        }

        const [recipientsRes, linksRes, eventsRes] = await Promise.all([
          env.DB.prepare(
            `SELECT
               r.*,
               (
                 SELECT MAX(ev.event_timestamp)
                 FROM tracking_events ev
                 WHERE ev.recipient_id = r.id AND ev.event_type = 'bounce'
               ) AS bounced_at,
               (
                 SELECT ev.proxy_provider
                 FROM tracking_events ev
                 WHERE ev.recipient_id = r.id AND ev.event_type = 'read_receipt'
                 ORDER BY ev.event_timestamp DESC
                 LIMIT 1
               ) AS delivery_source
             FROM recipients r
             WHERE r.email_id = ?
             ORDER BY r.created_at ASC`,
          )
            .bind(emailId)
            .all(),
          env.DB.prepare(
            `SELECT tl.id, tl.email_id, tl.recipient_id, tl.original_url, tl.click_count, tl.created_at, tl.revoked_at, r.recipient_email
             FROM tracking_links tl
             JOIN recipients r ON r.id = tl.recipient_id
             WHERE tl.email_id = ?
             ORDER BY tl.created_at ASC`,
          )
            .bind(emailId)
            .all(),
          env.DB.prepare(
            `SELECT
               ev.id, ev.email_id, ev.recipient_id, ev.link_id, ev.event_type,
               ev.event_timestamp, ev.event_classification, ev.user_agent_family,
               ev.proxy_provider, ev.created_at,
               r.recipient_email,
               tl.original_url
             FROM tracking_events ev
             JOIN recipients r ON r.id = ev.recipient_id
             LEFT JOIN tracking_links tl ON tl.id = ev.link_id
             WHERE ev.email_id = ?
             ORDER BY ev.event_timestamp DESC`,
          )
            .bind(emailId)
            .all(),
        ]);

        return jsonResponse(
          {
            email,
            recipients: recipientsRes.results,
            links: linksRes.results,
            events: eventsRes.results,
          },
          { corsHeaders },
        );
      }

      if (request.method === 'DELETE') {
        const result = await env.DB.prepare('DELETE FROM tracked_emails WHERE id = ? AND user_id = ?')
          .bind(emailId, authUser.uid)
          .run();
        if (!result.meta?.changes) {
          return jsonResponse({ error: 'Tracked email not found' }, { status: 404, corsHeaders });
        }
        return jsonResponse({ deleted: true }, { corsHeaders });
      }
    }

    // -------------------------------------------------------------------------
    // Analytics Endpoints
    // -------------------------------------------------------------------------
    if (request.method === 'GET' && path === '/api/analytics/overview') {
      await ensureUserRecord(env, authUser);
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') || 30)));
      const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

      const summary = await env.DB.prepare(
        `SELECT
           COUNT(*) AS total_tracked,
           SUM(CASE WHEN EXISTS (
             SELECT 1 FROM recipients r WHERE r.email_id = te.id AND r.first_open_at IS NOT NULL
           ) THEN 1 ELSE 0 END) AS with_open_signals,
           SUM(CASE WHEN EXISTS (
             SELECT 1 FROM recipients r WHERE r.email_id = te.id AND r.click_count > 0
           ) THEN 1 ELSE 0 END) AS with_click_activity,
           SUM(CASE WHEN NOT EXISTS (
             SELECT 1 FROM recipients r WHERE r.email_id = te.id AND r.first_open_at IS NOT NULL
           ) THEN 1 ELSE 0 END) AS no_open_signal
         FROM tracked_emails te
         WHERE te.user_id = ? AND te.sent_at >= ?`,
      )
        .bind(authUser.uid, cutoffIso)
        .first<{
          total_tracked: number;
          with_open_signals: number;
          with_click_activity: number;
          no_open_signal: number;
        }>();

      const total = summary?.total_tracked || 0;
      const withOpens = summary?.with_open_signals || 0;
      const withClicks = summary?.with_click_activity || 0;
      const noOpen = summary?.no_open_signal || 0;

      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);
      const todayIso = todayStart.toISOString();

      const todayStats = await env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM tracked_emails WHERE user_id = ? AND sent_at >= ?) AS tracked_today,
           (SELECT COUNT(*) FROM tracking_events ev JOIN tracked_emails te ON te.id = ev.email_id WHERE te.user_id = ? AND ev.event_type = 'pixel_request' AND ev.event_timestamp >= ?) AS opens_today,
           (SELECT COUNT(*) FROM tracking_events ev JOIN tracked_emails te ON te.id = ev.email_id WHERE te.user_id = ? AND ev.event_type = 'link_click' AND ev.event_timestamp >= ?) AS clicks_today`,
      )
        .bind(authUser.uid, todayIso, authUser.uid, todayIso, authUser.uid, todayIso)
        .first<{ tracked_today: number; opens_today: number; clicks_today: number }>();

      return jsonResponse(
        {
          totalTrackedEmails: total,
          emailsWithOpenSignals: withOpens,
          emailsWithClickActivity: withClicks,
          noOpenSignalDetected: noOpen,
          openSignalRate: total > 0 ? Math.round((withOpens / total) * 1000) / 10 : 0,
          clickEventRate: total > 0 ? Math.round((withClicks / total) * 1000) / 10 : 0,
          today: todayStats || { tracked_today: 0, opens_today: 0, clicks_today: 0 },
        },
        { corsHeaders },
      );
    }

    if (request.method === 'GET' && path === '/api/analytics/activity') {
      const days = Math.min(90, Math.max(7, Number(url.searchParams.get('days') || 14)));
      const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

      const [sentRes, eventsRes, recentRes] = await Promise.all([
        env.DB.prepare(
          `SELECT substr(sent_at, 1, 10) AS day, COUNT(*) AS tracked
           FROM tracked_emails
           WHERE user_id = ? AND sent_at >= ?
           GROUP BY substr(sent_at, 1, 10)`,
        )
          .bind(authUser.uid, cutoffIso)
          .all<{ day: string; tracked: number }>(),
        env.DB.prepare(
          `SELECT
             substr(ev.event_timestamp, 1, 10) AS day,
             SUM(CASE WHEN ev.event_type = 'pixel_request' THEN 1 ELSE 0 END) AS open_signals,
             SUM(CASE WHEN ev.event_type = 'link_click' THEN 1 ELSE 0 END) AS link_clicks,
             SUM(CASE WHEN ev.event_classification IN ('possible_proxy_or_prefetch', 'security_scanner_suspected') THEN 1 ELSE 0 END) AS automated_signals
           FROM tracking_events ev
           JOIN tracked_emails te ON te.id = ev.email_id
           WHERE te.user_id = ? AND ev.event_timestamp >= ?
           GROUP BY substr(ev.event_timestamp, 1, 10)`,
        )
          .bind(authUser.uid, cutoffIso)
          .all<{ day: string; open_signals: number; link_clicks: number; automated_signals: number }>(),
        env.DB.prepare(
          `SELECT
             ev.id, ev.email_id, ev.event_type, ev.event_timestamp,
             ev.event_classification, ev.user_agent_family, ev.proxy_provider,
             te.subject, te.provider, r.recipient_email, tl.original_url
           FROM tracking_events ev
           JOIN tracked_emails te ON te.id = ev.email_id
           JOIN recipients r ON r.id = ev.recipient_id
           LEFT JOIN tracking_links tl ON tl.id = ev.link_id
           WHERE te.user_id = ?
           ORDER BY ev.event_timestamp DESC
           LIMIT 30`,
        )
          .bind(authUser.uid)
          .all(),
      ]);

      const sentMap = new Map(sentRes.results.map((d) => [d.day, d.tracked]));
      const eventMap = new Map(eventsRes.results.map((d) => [d.day, d]));

      const series: Array<{
        date: string;
        trackedEmails: number;
        openSignals: number;
        linkClicks: number;
        automatedSignals: number;
      }> = [];

      for (let i = days - 1; i >= 0; i -= 1) {
        const dateStr = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
        const evt = eventMap.get(dateStr);
        series.push({
          date: dateStr,
          trackedEmails: sentMap.get(dateStr) || 0,
          openSignals: evt?.open_signals || 0,
          linkClicks: evt?.link_clicks || 0,
          automatedSignals: evt?.automated_signals || 0,
        });
      }

      return jsonResponse({ daily: series, recentEvents: recentRes.results }, { corsHeaders });
    }

    if (request.method === 'GET' && path === '/api/analytics/providers') {
      const { results } = await env.DB.prepare(
        `SELECT
           te.provider,
           COUNT(*) AS total_emails,
           SUM(CASE WHEN EXISTS (
             SELECT 1 FROM recipients r WHERE r.email_id = te.id AND r.first_open_at IS NOT NULL
           ) THEN 1 ELSE 0 END) AS open_signals,
           SUM(CASE WHEN EXISTS (
             SELECT 1 FROM recipients r WHERE r.email_id = te.id AND r.click_count > 0
           ) THEN 1 ELSE 0 END) AS link_clicks
         FROM tracked_emails te
         WHERE te.user_id = ?
         GROUP BY te.provider`,
      )
        .bind(authUser.uid)
        .all<{ provider: string; total_emails: number; open_signals: number; link_clicks: number }>();

      const map = new Map(results.map((r) => [r.provider, r]));
      const providers = ['gmail', 'outlook', 'yahoo'].map((p) => ({
        provider: p,
        label: p === 'gmail' ? 'Gmail' : p === 'outlook' ? 'Outlook Web' : 'Yahoo Mail',
        totalEmails: map.get(p)?.total_emails || 0,
        openSignals: map.get(p)?.open_signals || 0,
        linkClicks: map.get(p)?.link_clicks || 0,
      }));

      return jsonResponse({ providers }, { corsHeaders });
    }

    // -------------------------------------------------------------------------
    // Settings & Preferences
    // -------------------------------------------------------------------------
    if (request.method === 'GET' && path === '/api/settings') {
      await ensureUserRecord(env, authUser);
      const [profile, preferences, notifications, accountsRes] = await Promise.all([
        env.DB.prepare(
          'SELECT id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at FROM users WHERE id = ?',
        )
          .bind(authUser.uid)
          .first(),
        env.DB.prepare('SELECT * FROM user_preferences WHERE user_id = ?').bind(authUser.uid).first(),
        env.DB.prepare('SELECT * FROM notification_settings WHERE user_id = ?').bind(authUser.uid).first(),
        env.DB.prepare('SELECT * FROM email_accounts WHERE user_id = ? ORDER BY created_at DESC')
          .bind(authUser.uid)
          .all(),
      ]);

      return jsonResponse(
        {
          profile,
          preferences,
          notifications,
          accounts: accountsRes.results,
        },
        { corsHeaders },
      );
    }

    if (request.method === 'PUT' && path === '/api/settings') {
      await ensureUserRecord(env, authUser);
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const now = new Date().toISOString();

      const current =
        (await env.DB.prepare('SELECT * FROM user_preferences WHERE user_id = ?')
          .bind(authUser.uid)
          .first<Record<string, number | string>>()) || {};

      const globalTracking =
        typeof body.global_tracking_enabled === 'boolean'
          ? Number(body.global_tracking_enabled)
          : Number(current.global_tracking_enabled ?? 1);
      const defaultCompose =
        typeof body.default_compose_tracking === 'boolean'
          ? Number(body.default_compose_tracking)
          : Number(current.default_compose_tracking ?? 0);
      const gmailEnabled =
        typeof body.gmail_enabled === 'boolean' ? Number(body.gmail_enabled) : Number(current.gmail_enabled ?? 1);
      const outlookEnabled =
        typeof body.outlook_enabled === 'boolean'
          ? Number(body.outlook_enabled)
          : Number(current.outlook_enabled ?? 1);
      const yahooEnabled =
        typeof body.yahoo_enabled === 'boolean' ? Number(body.yahoo_enabled) : Number(current.yahoo_enabled ?? 1);
      const trackLinks =
        typeof body.track_links_by_default === 'boolean'
          ? Number(body.track_links_by_default)
          : Number(current.track_links_by_default ?? 1);
      const retentionDays =
        typeof body.retention_days === 'number'
          ? Math.min(365, Math.max(7, Math.round(body.retention_days)))
          : Number(current.retention_days ?? 90);

      await env.DB.prepare(
        `UPDATE user_preferences
         SET global_tracking_enabled = ?,
             default_compose_tracking = ?,
             gmail_enabled = ?,
             outlook_enabled = ?,
             yahoo_enabled = ?,
             track_links_by_default = ?,
             retention_days = ?,
             updated_at = ?
         WHERE user_id = ?`,
      )
        .bind(
          globalTracking,
          defaultCompose,
          gmailEnabled,
          outlookEnabled,
          yahooEnabled,
          trackLinks,
          retentionDays,
          now,
          authUser.uid,
        )
        .run();

      if (typeof body.plan === 'string' && ['starter', 'pro', 'team'].includes(body.plan)) {
        await env.DB.prepare('UPDATE users SET plan = ?, updated_at = ? WHERE id = ?')
          .bind(body.plan, now, authUser.uid)
          .run();
      }

      if (
        typeof body.display_name === 'string' &&
        body.display_name.trim().length > 0 &&
        body.display_name.trim().length <= 120
      ) {
        await env.DB.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?')
          .bind(body.display_name.trim(), now, authUser.uid)
          .run();
      }

      const updated = await env.DB.prepare('SELECT * FROM user_preferences WHERE user_id = ?')
        .bind(authUser.uid)
        .first();
      return jsonResponse({ preferences: updated }, { corsHeaders });
    }

    if (request.method === 'PUT' && path === '/api/settings/notifications') {
      await ensureUserRecord(env, authUser);
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const now = new Date().toISOString();

      const current =
        (await env.DB.prepare('SELECT * FROM notification_settings WHERE user_id = ?')
          .bind(authUser.uid)
          .first<Record<string, number | string>>()) || {};
      const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

      const openNotif =
        typeof body.open_notifications === 'boolean'
          ? Number(body.open_notifications)
          : Number(current.open_notifications ?? 1);
      const clickNotif =
        typeof body.click_notifications === 'boolean'
          ? Number(body.click_notifications)
          : Number(current.click_notifications ?? 1);
      const issueNotif =
        typeof body.issue_notifications === 'boolean'
          ? Number(body.issue_notifications)
          : Number(current.issue_notifications ?? 1);
      const quietEnabled =
        typeof body.quiet_hours_enabled === 'boolean'
          ? Number(body.quiet_hours_enabled)
          : Number(current.quiet_hours_enabled ?? 0);
      const quietStart =
        typeof body.quiet_hours_start === 'string' && timeRegex.test(body.quiet_hours_start)
          ? body.quiet_hours_start
          : String(current.quiet_hours_start ?? '22:00');
      const quietEnd =
        typeof body.quiet_hours_end === 'string' && timeRegex.test(body.quiet_hours_end)
          ? body.quiet_hours_end
          : String(current.quiet_hours_end ?? '07:00');
      const soundEnabled =
        typeof body.sound_enabled === 'boolean' ? Number(body.sound_enabled) : Number(current.sound_enabled ?? 1);

      await env.DB.prepare(
        `UPDATE notification_settings
         SET open_notifications = ?,
             click_notifications = ?,
             issue_notifications = ?,
             quiet_hours_enabled = ?,
             quiet_hours_start = ?,
             quiet_hours_end = ?,
             sound_enabled = ?,
             updated_at = ?
         WHERE user_id = ?`,
      )
        .bind(openNotif, clickNotif, issueNotif, quietEnabled, quietStart, quietEnd, soundEnabled, now, authUser.uid)
        .run();

      const updated = await env.DB.prepare('SELECT * FROM notification_settings WHERE user_id = ?')
        .bind(authUser.uid)
        .first();
      return jsonResponse({ notifications: updated }, { corsHeaders });
    }

    // -------------------------------------------------------------------------
    // Connected Accounts
    // -------------------------------------------------------------------------
    if (request.method === 'POST' && path === '/api/accounts') {
      await ensureUserRecord(env, authUser);
      const body = (await request.json().catch(() => ({}))) as {
        provider?: string;
        email_address?: string;
        display_name?: string;
      };
      const provider = String(body.provider || '').toLowerCase();
      const emailAddress = String(body.email_address || '').trim().toLowerCase();
      const displayName = String(body.display_name || '').trim().slice(0, 80);

      if (!VALID_PROVIDERS.has(provider)) {
        return jsonResponse({ error: 'Invalid email provider' }, { status: 400, corsHeaders });
      }
      if (!EMAIL_REGEX.test(emailAddress) || emailAddress.length > 254) {
        return jsonResponse({ error: 'Valid email address is required' }, { status: 400, corsHeaders });
      }

      const id = `acc_${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO email_accounts (id, user_id, provider, email_address, display_name, enabled, last_synced_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
         ON CONFLICT(user_id, provider, email_address) DO UPDATE SET
           display_name = excluded.display_name,
           enabled = 1,
           updated_at = excluded.updated_at`,
      )
        .bind(id, authUser.uid, provider, emailAddress, displayName || emailAddress, now, now, now)
        .run();

      const { results } = await env.DB.prepare('SELECT * FROM email_accounts WHERE user_id = ? ORDER BY created_at DESC')
        .bind(authUser.uid)
        .all();
      return jsonResponse({ accounts: results }, { status: 201, corsHeaders });
    }

    const accountByIdMatch = /^\/api\/accounts\/([^/]+)$/.exec(path);
    if (accountByIdMatch) {
      const accountId = decodeURIComponent(accountByIdMatch[1]);
      if (request.method === 'PATCH') {
        const body = (await request.json().catch(() => ({}))) as { enabled?: boolean };
        const enabled = Boolean(body.enabled);
        const now = new Date().toISOString();
        const result = await env.DB.prepare(
          'UPDATE email_accounts SET enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(enabled ? 1 : 0, now, accountId, authUser.uid)
          .run();
        if (!result.meta?.changes) {
          return jsonResponse({ error: 'Connected account not found' }, { status: 404, corsHeaders });
        }
        return jsonResponse({ updated: true }, { corsHeaders });
      }

      if (request.method === 'DELETE') {
        const result = await env.DB.prepare('DELETE FROM email_accounts WHERE id = ? AND user_id = ?')
          .bind(accountId, authUser.uid)
          .run();
        if (!result.meta?.changes) {
          return jsonResponse({ error: 'Connected account not found' }, { status: 404, corsHeaders });
        }
        return jsonResponse({ deleted: true }, { corsHeaders });
      }
    }

    // -------------------------------------------------------------------------
    // Notifications
    // -------------------------------------------------------------------------
    if (request.method === 'GET' && path === '/api/notifications') {
      const { results } = await env.DB.prepare(
        'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
      )
        .bind(authUser.uid)
        .all();
      return jsonResponse({ notifications: results }, { corsHeaders });
    }

    if (request.method === 'POST' && path === '/api/notifications/read-all') {
      const now = new Date().toISOString();
      await env.DB.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ?')
        .bind(now, authUser.uid)
        .run();
      return jsonResponse({ readAll: true }, { corsHeaders });
    }

    const notifReadMatch = /^\/api\/notifications\/([^/]+)\/read$/.exec(path);
    if (request.method === 'PUT' && notifReadMatch) {
      const notificationId = decodeURIComponent(notifReadMatch[1]);
      const now = new Date().toISOString();
      const result = await env.DB.prepare(
        'UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?',
      )
        .bind(now, notificationId, authUser.uid)
        .run();
      if (!result.meta?.changes) {
        return jsonResponse({ error: 'Notification not found' }, { status: 404, corsHeaders });
      }
      return jsonResponse({ read: true, readAt: now }, { corsHeaders });
    }

    // -------------------------------------------------------------------------
    // Account Deletion (GDPR)
    // -------------------------------------------------------------------------
    if (request.method === 'DELETE' && path === '/api/account') {
      await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(authUser.uid).run();
      return jsonResponse({ deleted: true }, { corsHeaders });
    }

    return jsonResponse({ error: 'Not found' }, { status: 404, corsHeaders });
  },
};
