interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
  all<T = unknown>(): Promise<{ results: T[] }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

export interface Env {
  DB: D1Database;
  APP_URL: string;
  FIREBASE_PROJECT_ID: string;
  MAILPULSE_TOKEN_PEPPER?: string;
}

const TRANSPARENT_PIXEL_BYTES = Uint8Array.from(
  atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'),
  (c) => c.charCodeAt(0),
);

async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function sanitizeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.endsWith('.local')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function classifyUa(ua: string, isClick: boolean): { classification: string; family: string; proxy: string | null } {
  if (/GoogleImageProxy|ggpht\.com/i.test(ua)) {
    return { classification: 'possible_proxy_or_prefetch', family: 'Google Image Proxy', proxy: 'Google Image Proxy' };
  }
  if (/YahooMailProxy/i.test(ua)) {
    return { classification: 'possible_proxy_or_prefetch', family: 'Yahoo Mail Proxy', proxy: 'Yahoo Mail Proxy' };
  }
  if (/Proofpoint|Mimecast|Barracuda|Defender|SafeLinks|bot|crawler|curl|python/i.test(ua)) {
    return {
      classification: isClick ? 'security_scanner_suspected' : 'possible_proxy_or_prefetch',
      family: 'Automated Scanner',
      proxy: 'Security Scanner / Prefetch',
    };
  }
  return { classification: 'estimated_human_signal', family: 'Web / Mail Client', proxy: null };
}

async function verifyFirebaseJwt(authHeader: string | null, projectId: string): Promise<{ uid: string; email: string } | null> {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'))) as { kid?: string; alg?: string };
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      aud?: string;
      iss?: string;
      sub?: string;
      email?: string;
      exp?: number;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      !payload.sub ||
      !payload.email ||
      !payload.exp ||
      payload.exp < nowSec
    ) {
      return null;
    }

    const jwksRes = await fetch(
      'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
    );
    if (!jwksRes.ok) return null;
    const jwks = (await jwksRes.json()) as { keys: Array<JsonWebKey & { kid?: string }> };
    const jwk = jwks.keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const sigBytes = Uint8Array.from(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const dataBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, dataBytes);
    if (!valid) return null;

    return { uid: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'GET' && path.startsWith('/api/track/')) {
      const token = path.slice('/api/track/'.length);
      const tokenHash = await sha256Hex(`${env.MAILPULSE_TOKEN_PEPPER || ''}${token}`);
      const row = await env.DB.prepare(
        `SELECT tt.email_id, tt.recipient_id, te.user_id, te.subject, te.status
         FROM tracking_tokens tt
         JOIN tracked_emails te ON te.id = tt.email_id
         WHERE tt.token_hash = ? AND tt.revoked_at IS NULL AND te.revoked_at IS NULL AND te.tracking_enabled = 1`,
      )
        .bind(tokenHash)
        .first<{ email_id: string; recipient_id: string; user_id: string; subject: string; status: string }>();

      if (row) {
        const now = new Date().toISOString();
        const ua = request.headers.get('user-agent') || '';
        const c = classifyUa(ua, false);
        const isAuto = c.classification !== 'estimated_human_signal' ? 1 : 0;

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO tracking_events (id, email_id, recipient_id, event_type, event_timestamp, event_classification, user_agent_family, proxy_provider, created_at)
             VALUES (?, ?, ?, 'pixel_request', ?, ?, ?, ?, ?)`,
          ).bind(crypto.randomUUID(), row.email_id, row.recipient_id, now, c.classification, c.family, c.proxy, now),
          env.DB.prepare(
            `UPDATE recipients
             SET first_open_at = COALESCE(first_open_at, ?),
                 last_open_at = ?,
                 raw_image_requests = raw_image_requests + 1,
                 automated_requests = automated_requests + ?,
                 estimated_human_opens = estimated_human_opens + ?
             WHERE id = ?`,
          ).bind(now, now, isAuto, isAuto ? 0 : 1, row.recipient_id),
        ]);
      }

      return new Response(TRANSPARENT_PIXEL_BYTES, {
        status: 200,
        headers: {
          'Content-Type': 'image/gif',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    if (request.method === 'GET' && path.startsWith('/api/click/')) {
      const token = path.slice('/api/click/'.length);
      const tokenHash = await sha256Hex(`${env.MAILPULSE_TOKEN_PEPPER || ''}${token}`);
      const link = await env.DB.prepare(
        `SELECT tl.id, tl.email_id, tl.recipient_id, tl.original_url, tl.revoked_at
         FROM tracking_links tl WHERE tl.token_hash = ?`,
      )
        .bind(tokenHash)
        .first<{ id: string; email_id: string; recipient_id: string; original_url: string; revoked_at: string | null }>();

      if (!link) return new Response('Not found', { status: 404 });
      const safe = sanitizeUrl(link.original_url);
      if (!safe) return new Response('Blocked destination', { status: 400 });

      if (!link.revoked_at) {
        const now = new Date().toISOString();
        const c = classifyUa(request.headers.get('user-agent') || '', true);
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO tracking_events (id, email_id, recipient_id, link_id, event_type, event_timestamp, event_classification, user_agent_family, proxy_provider, created_at)
             VALUES (?, ?, ?, ?, 'link_click', ?, ?, ?, ?, ?)`,
          ).bind(crypto.randomUUID(), link.email_id, link.recipient_id, link.id, now, c.classification, c.family, c.proxy, now),
          env.DB.prepare(`UPDATE tracking_links SET click_count = click_count + 1 WHERE id = ?`).bind(link.id),
          env.DB.prepare(`UPDATE recipients SET click_count = click_count + 1 WHERE id = ?`).bind(link.recipient_id),
          env.DB.prepare(`UPDATE tracked_emails SET status = 'Link Clicked' WHERE id = ?`).bind(link.email_id),
        ]);
      }

      return Response.redirect(safe, 302);
    }

    // Authenticated API routes
    const authUser = await verifyFirebaseJwt(request.headers.get('authorization'), env.FIREBASE_PROJECT_ID);
    if (!authUser) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (request.method === 'POST' && path === '/api/auth/verify') {
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO users (id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at)
         VALUES (?, ?, ?, 'starter', 1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at`,
      )
        .bind(authUser.uid, authUser.email, authUser.email.split('@')[0], now, now)
        .run();
      return Response.json({ verified: true, uid: authUser.uid });
    }

    if (request.method === 'GET' && path === '/api/emails') {
      const { results } = await env.DB.prepare(
        `SELECT * FROM tracked_emails WHERE user_id = ? ORDER BY sent_at DESC LIMIT 200`,
      )
        .bind(authUser.uid)
        .all();
      return Response.json({ emails: results });
    }

    if (request.method === 'POST' && path === '/api/emails') {
      const body = (await request.json()) as {
        provider: string;
        subject: string;
        recipients: string[];
        links?: string[];
      };
      const emailId = `eml_${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const pixelToken = generateToken();
      const pixelHash = await sha256Hex(`${env.MAILPULSE_TOKEN_PEPPER || ''}${pixelToken}`);
      const recipientId = `rcp_${crypto.randomUUID()}`;

      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO tracked_emails (id, user_id, provider, subject, sent_at, tracking_enabled, status, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 'Sent', ?)`,
        ).bind(emailId, authUser.uid, body.provider, body.subject, now, now),
        env.DB.prepare(`INSERT INTO recipients (id, email_id, recipient_email, created_at) VALUES (?, ?, ?, ?)`).bind(
          recipientId,
          emailId,
          body.recipients[0] || '',
          now,
        ),
        env.DB.prepare(
          `INSERT INTO tracking_tokens (id, email_id, recipient_id, token_hash, token_type, created_at)
           VALUES (?, ?, ?, ?, 'pixel', ?)`,
        ).bind(`tok_${crypto.randomUUID()}`, emailId, recipientId, pixelHash, now),
      ]);

      return Response.json(
        {
          email: { id: emailId, provider: body.provider, subject: body.subject, sentAt: now },
          recipients: [
            {
              recipientId,
              recipientEmail: body.recipients[0],
              pixelToken,
              pixelUrl: `${env.APP_URL}/api/track/${pixelToken}`,
              links: [],
            },
          ],
        },
        { status: 201 },
      );
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },
};
