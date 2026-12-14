import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { db, ensureUserRecord } from './db.ts';
import { requireAuth, type AuthenticatedRequest } from './auth.ts';
import { createZipFromDirectory } from './zip.ts';
import {
  TRANSPARENT_PIXEL_GIF,
  classifyClickRequest,
  classifyPixelRequest,
  generateTrackingToken,
  hashTrackingToken,
  isValidTrackingTokenFormat,
  isWithinQuietHours,
  sanitizeDestinationUrl,
} from './tracking.ts';

const VALID_PROVIDERS = new Set(['gmail', 'outlook', 'yahoo']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Lightweight sliding-window rate limiter per route bucket
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function createNotificationIfAllowed(params: {
  userId: string;
  emailId: string;
  eventType: 'open_signal' | 'link_click' | 'tracking_issue';
  title: string;
  message: string;
  dedupeKey?: string;
}): void {
  const settings = db
    .prepare('SELECT * FROM notification_settings WHERE user_id = ?')
    .get(params.userId) as
    | {
        open_notifications: number;
        click_notifications: number;
        issue_notifications: number;
        quiet_hours_enabled: number;
        quiet_hours_start: string;
        quiet_hours_end: string;
      }
    | undefined;

  if (settings) {
    if (params.eventType === 'open_signal' && !settings.open_notifications) return;
    if (params.eventType === 'link_click' && !settings.click_notifications) return;
    if (params.eventType === 'tracking_issue' && !settings.issue_notifications) return;
    if (isWithinQuietHours(settings)) return;
  }

  const id = `notif_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO notifications (id, user_id, email_id, event_type, title, message, dedupe_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, params.userId, params.emailId, params.eventType, params.title, params.message, params.dedupeKey || null, now);
  } catch {
    // Deduplication index intentionally suppresses duplicate spam notifications
  }
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Health probe
  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'mailpulse-api', timestamp: new Date().toISOString() });
  });

  // ---------------------------------------------------------------------------
  // Authentication verification & profile bootstrap
  // ---------------------------------------------------------------------------
  router.post('/auth/verify', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
    });
    const profile = db.prepare('SELECT id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at FROM users WHERE id = ?').get(user.uid);
    res.json({ verified: true, emailVerified: user.emailVerified, user: profile });
  });

  // ---------------------------------------------------------------------------
  // Public Tracking Pixel Endpoint: GET /api/track/:token
  // ---------------------------------------------------------------------------
  router.get('/track/:token', (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    const bucketKey = `track:${token.slice(0, 16)}`;

    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (!isValidTrackingTokenFormat(token) || !checkRateLimit(bucketKey, 60, 60_000)) {
      res.status(200).send(TRANSPARENT_PIXEL_GIF);
      return;
    }

    const tokenHash = hashTrackingToken(token);
    const tokenRecord = db
      .prepare(`
        SELECT
          tt.id AS token_id,
          tt.email_id,
          tt.recipient_id,
          tt.revoked_at,
          te.user_id,
          te.subject,
          te.sent_at,
          te.tracking_enabled,
          te.status AS email_status,
          te.revoked_at AS email_revoked_at,
          r.recipient_email,
          r.first_open_at
        FROM tracking_tokens tt
        JOIN tracked_emails te ON te.id = tt.email_id
        JOIN recipients r ON r.id = tt.recipient_id
        WHERE tt.token_hash = ? AND tt.token_type = 'pixel'
      `)
      .get(tokenHash) as
      | {
          token_id: string;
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
          first_open_at: string | null;
        }
      | undefined;

    if (!tokenRecord || tokenRecord.revoked_at || tokenRecord.email_revoked_at || !tokenRecord.tracking_enabled) {
      res.status(200).send(TRANSPARENT_PIXEL_GIF);
      return;
    }

    const now = new Date().toISOString();
    const userAgent = String(req.headers['user-agent'] || '');
    const classified = classifyPixelRequest({
      userAgent,
      sentAtIso: tokenRecord.sent_at,
    });

    const isAutomated = classified.classification !== 'estimated_human_signal';

    db.transaction(() => {
      db.prepare(`
        INSERT INTO tracking_events (
          id, email_id, recipient_id, link_id, event_type, event_timestamp,
          event_classification, user_agent_family, proxy_provider, created_at
        ) VALUES (?, ?, ?, NULL, 'pixel_request', ?, ?, ?, ?, ?)
      `).run(
        `evt_${crypto.randomUUID()}`,
        tokenRecord.email_id,
        tokenRecord.recipient_id,
        now,
        classified.classification,
        classified.userAgentFamily,
        classified.proxyProvider,
        now,
      );

      db.prepare(`
        UPDATE recipients
        SET
          first_open_at = COALESCE(first_open_at, ?),
          last_open_at = ?,
          raw_image_requests = raw_image_requests + 1,
          automated_requests = automated_requests + ?,
          estimated_human_opens = estimated_human_opens + ?
        WHERE id = ?
      `).run(
        now,
        now,
        isAutomated ? 1 : 0,
        isAutomated ? 0 : 1,
        tokenRecord.recipient_id,
      );

      if (tokenRecord.email_status === 'Sent' || tokenRecord.email_status === 'No Open Signal') {
        db.prepare(`UPDATE tracked_emails SET status = 'Open Signal Detected' WHERE id = ?`).run(
          tokenRecord.email_id,
        );
      }
    })();

    createNotificationIfAllowed({
      userId: tokenRecord.user_id,
      emailId: tokenRecord.email_id,
      eventType: 'open_signal',
      title: 'Open Signal Detected',
      message: `MailPulse: An open signal was detected for "${tokenRecord.subject}" (${tokenRecord.recipient_email}).`,
      dedupeKey: `open:${tokenRecord.email_id}:${tokenRecord.recipient_id}`,
    });

    res.status(200).send(TRANSPARENT_PIXEL_GIF);
  });

  // ---------------------------------------------------------------------------
  // Public Link Redirect Endpoint: GET /api/click/:token
  // ---------------------------------------------------------------------------
  router.get('/click/:token', (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    if (!isValidTrackingTokenFormat(token) || !checkRateLimit(`click:${token.slice(0, 16)}`, 60, 60_000)) {
      res.status(400).send('Invalid tracking link');
      return;
    }

    const tokenHash = hashTrackingToken(token);
    const linkRecord = db
      .prepare(`
        SELECT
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
        WHERE tl.token_hash = ?
      `)
      .get(tokenHash) as
      | {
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
        }
      | undefined;

    if (!linkRecord) {
      res.status(404).send('Tracking link not found');
      return;
    }

    const safeUrl = sanitizeDestinationUrl(linkRecord.original_url);
    if (!safeUrl) {
      res.status(400).send('Destination URL rejected by security policy');
      return;
    }

    if (linkRecord.revoked_at || linkRecord.email_revoked_at || !linkRecord.tracking_enabled) {
      res.redirect(302, safeUrl);
      return;
    }

    const now = new Date().toISOString();
    const userAgent = String(req.headers['user-agent'] || '');
    const classified = classifyClickRequest({
      userAgent,
      sentAtIso: linkRecord.sent_at,
    });

    db.transaction(() => {
      db.prepare(`
        INSERT INTO tracking_events (
          id, email_id, recipient_id, link_id, event_type, event_timestamp,
          event_classification, user_agent_family, proxy_provider, created_at
        ) VALUES (?, ?, ?, ?, 'link_click', ?, ?, ?, ?, ?)
      `).run(
        `evt_${crypto.randomUUID()}`,
        linkRecord.email_id,
        linkRecord.recipient_id,
        linkRecord.link_id,
        now,
        classified.classification,
        classified.userAgentFamily,
        classified.proxyProvider,
        now,
      );

      db.prepare(`UPDATE tracking_links SET click_count = click_count + 1 WHERE id = ?`).run(
        linkRecord.link_id,
      );
      db.prepare(`UPDATE recipients SET click_count = click_count + 1 WHERE id = ?`).run(
        linkRecord.recipient_id,
      );
      db.prepare(`UPDATE tracked_emails SET status = 'Link Clicked' WHERE id = ?`).run(
        linkRecord.email_id,
      );
    })();

    createNotificationIfAllowed({
      userId: linkRecord.user_id,
      emailId: linkRecord.email_id,
      eventType: 'link_click',
      title: 'Tracked Link Clicked',
      message: `MailPulse: ${linkRecord.recipient_email} triggered a tracked link in "${linkRecord.subject}".`,
      dedupeKey: `click:${linkRecord.link_id}:${Math.floor(Date.now() / 60_000)}`,
    });

    res.redirect(302, safeUrl);
  });

  // ---------------------------------------------------------------------------
  // Authenticated Tracked Emails API
  // ---------------------------------------------------------------------------
  router.post('/emails', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });

    if (!checkRateLimit(`create:${user.uid}`, 120, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded for creating tracked emails' });
      return;
    }

    const body = req.body as {
      provider?: string;
      subject?: string;
      recipients?: string[];
      links?: string[];
      trackingEnabled?: boolean;
      sentAt?: string;
    };

    const provider = String(body.provider || '').toLowerCase();
    if (!VALID_PROVIDERS.has(provider)) {
      res.status(400).json({ error: 'Invalid provider. Expected gmail, outlook, or yahoo.' });
      return;
    }

    const subject = String(body.subject || '').trim().slice(0, 300);
    if (!subject) {
      res.status(400).json({ error: 'Email subject is required.' });
      return;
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
      res.status(400).json({ error: 'At least one valid recipient email address is required.' });
      return;
    }

    const trackingEnabled = body.trackingEnabled !== false;
    if (!trackingEnabled) {
      res.status(400).json({ error: 'Tracking must be enabled before creating a tracking record.' });
      return;
    }

    const rawLinks = Array.isArray(body.links) ? body.links : [];
    const validLinks = Array.from(
      new Set(
        rawLinks
          .map((url) => sanitizeDestinationUrl(String(url || '')))
          .filter((url): url is string => url !== null),
      ),
    ).slice(0, 50);

    const emailId = `eml_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const sentAt = body.sentAt && !Number.isNaN(Date.parse(body.sentAt)) ? new Date(body.sentAt).toISOString() : now;
    const baseUrl = getBaseUrl(req);

    const recipientOutputs: Array<{
      recipientId: string;
      recipientEmail: string;
      pixelToken: string;
      pixelUrl: string;
      links: Array<{ linkId: string; originalUrl: string; clickToken: string; clickUrl: string }>;
    }> = [];

    db.transaction(() => {
      db.prepare(`
        INSERT INTO tracked_emails (id, user_id, provider, subject, sent_at, tracking_enabled, status, created_at)
        VALUES (?, ?, ?, ?, ?, 1, 'Sent', ?)
      `).run(emailId, user.uid, provider, subject, sentAt, now);

      for (const recipientEmail of recipients) {
        const recipientId = `rcp_${crypto.randomUUID()}`;
        db.prepare(`
          INSERT INTO recipients (id, email_id, recipient_email, created_at)
          VALUES (?, ?, ?, ?)
        `).run(recipientId, emailId, recipientEmail, now);

        const pixelToken = generateTrackingToken();
        const pixelTokenHash = hashTrackingToken(pixelToken);
        db.prepare(`
          INSERT INTO tracking_tokens (id, email_id, recipient_id, token_hash, token_type, created_at)
          VALUES (?, ?, ?, ?, 'pixel', ?)
        `).run(`tok_${crypto.randomUUID()}`, emailId, recipientId, pixelTokenHash, now);

        const linkResults: Array<{
          linkId: string;
          originalUrl: string;
          clickToken: string;
          clickUrl: string;
        }> = [];

        for (const originalUrl of validLinks) {
          const linkId = `lnk_${crypto.randomUUID()}`;
          const clickToken = generateTrackingToken();
          const clickTokenHash = hashTrackingToken(clickToken);

          db.prepare(`
            INSERT INTO tracking_links (id, email_id, recipient_id, original_url, token_hash, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(linkId, emailId, recipientId, originalUrl, clickTokenHash, now);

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
    })();

    res.status(201).json({
      email: {
        id: emailId,
        provider,
        subject,
        sentAt,
        status: 'Sent',
        trackingEnabled: true,
      },
      recipients: recipientOutputs,
    });
  });

  router.get('/emails', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });

    const provider = String(req.query.provider || '').toLowerCase();
    const status = String(req.query.status || '');
    const search = String(req.query.search || '').trim().toLowerCase();
    const days = Math.min(365, Math.max(1, Number(req.query.days || 90)));
    const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const rows = db
      .prepare(`
        SELECT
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
        LIMIT 250
      `)
      .all(user.uid, cutoffIso) as Array<{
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
    }>;

    const recipientRows = db
      .prepare(`
        SELECT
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
        ORDER BY r.created_at ASC
      `)
      .all(user.uid, cutoffIso) as Array<{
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
    }>;

    const recipientsByEmail = new Map<string, typeof recipientRows>();
    for (const r of recipientRows) {
      const list = recipientsByEmail.get(r.email_id) || [];
      list.push(r);
      recipientsByEmail.set(r.email_id, list);
    }

    const enriched = rows.map((row) => {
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

    res.json({ emails: filtered });
  });

  router.get('/emails/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const emailId = String(req.params.id || '');

    const email = db
      .prepare('SELECT * FROM tracked_emails WHERE id = ? AND user_id = ?')
      .get(emailId, user.uid) as Record<string, unknown> | undefined;

    if (!email) {
      res.status(404).json({ error: 'Tracked email not found' });
      return;
    }

    const recipients = db
      .prepare(`
        SELECT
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
        ORDER BY r.created_at ASC
      `)
      .all(emailId);

    const links = db
      .prepare(`
        SELECT tl.id, tl.email_id, tl.recipient_id, tl.original_url, tl.click_count, tl.created_at, tl.revoked_at, r.recipient_email
        FROM tracking_links tl
        JOIN recipients r ON r.id = tl.recipient_id
        WHERE tl.email_id = ?
        ORDER BY tl.created_at ASC
      `)
      .all(emailId);

    const events = db
      .prepare(`
        SELECT
          ev.id, ev.email_id, ev.recipient_id, ev.link_id, ev.event_type,
          ev.event_timestamp, ev.event_classification, ev.user_agent_family,
          ev.proxy_provider, ev.created_at,
          r.recipient_email,
          tl.original_url
        FROM tracking_events ev
        JOIN recipients r ON r.id = ev.recipient_id
        LEFT JOIN tracking_links tl ON tl.id = ev.link_id
        WHERE ev.email_id = ?
        ORDER BY ev.event_timestamp DESC
      `)
      .all(emailId);

    res.json({ email, recipients, links, events });
  });

  // Explicit returned read receipt recording (distinct from pixel estimation)
  router.post('/emails/:id/read-receipt', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const emailId = String(req.params.id || '');
    const body = (req.body || {}) as { recipientId?: string; source?: string };
    const email = db
      .prepare('SELECT id FROM tracked_emails WHERE id = ? AND user_id = ?')
      .get(emailId, user.uid) as { id: string } | undefined;

    if (!email) {
      res.status(404).json({ error: 'Tracked email not found' });
      return;
    }

    const recipient = body.recipientId
      ? (db
          .prepare('SELECT id FROM recipients WHERE id = ? AND email_id = ?')
          .get(String(body.recipientId), emailId) as { id: string } | undefined)
      : (db.prepare('SELECT id FROM recipients WHERE email_id = ? ORDER BY created_at ASC LIMIT 1').get(emailId) as
          | { id: string }
          | undefined);

    if (!recipient) {
      res.status(404).json({ error: 'No recipient found for email' });
      return;
    }

    const sourceLabel =
      typeof body.source === 'string' && body.source.trim()
        ? body.source.trim().slice(0, 120)
        : 'MDN / Explicit Receipt';
    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`
        INSERT INTO tracking_events (
          id, email_id, recipient_id, link_id, event_type, event_timestamp,
          event_classification, user_agent_family, proxy_provider, created_at
        ) VALUES (?, ?, ?, NULL, 'read_receipt', ?, 'explicit_read_receipt', 'MDN / Explicit Receipt', ?, ?)
      `).run(`evt_${crypto.randomUUID()}`, emailId, recipient.id, now, sourceLabel, now);

      db.prepare(`UPDATE recipients SET read_receipt_confirmed_at = COALESCE(read_receipt_confirmed_at, ?) WHERE id = ?`).run(
        now,
        recipient.id,
      );
    })();

    res.json({ recorded: true, recipientId: recipient.id, source: sourceLabel, timestamp: now });
  });

  // Explicit delivery confirmation from DSN / SMTP / provider receipt
  router.post('/emails/:id/delivery-confirm', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const emailId = String(req.params.id || '');
    const body = (req.body || {}) as { recipientId?: string; source?: string };
    const email = db
      .prepare('SELECT id FROM tracked_emails WHERE id = ? AND user_id = ?')
      .get(emailId, user.uid) as { id: string } | undefined;

    if (!email) {
      res.status(404).json({ error: 'Tracked email not found' });
      return;
    }

    const recipient = body.recipientId
      ? (db
          .prepare('SELECT id FROM recipients WHERE id = ? AND email_id = ?')
          .get(String(body.recipientId), emailId) as { id: string } | undefined)
      : (db.prepare('SELECT id FROM recipients WHERE email_id = ? ORDER BY created_at ASC LIMIT 1').get(emailId) as
          | { id: string }
          | undefined);

    if (!recipient) {
      res.status(404).json({ error: 'No recipient found for email' });
      return;
    }

    const sourceLabel =
      typeof body.source === 'string' && body.source.trim()
        ? body.source.trim().slice(0, 120)
        : 'Delivery Status Notification (DSN)';
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare(`
        INSERT INTO tracking_events (
          id, email_id, recipient_id, link_id, event_type, event_timestamp,
          event_classification, user_agent_family, proxy_provider, created_at
        ) VALUES (?, ?, ?, NULL, 'read_receipt', ?, 'explicit_read_receipt', 'Delivery Confirmation', ?, ?)
      `).run(`evt_${crypto.randomUUID()}`, emailId, recipient.id, now, sourceLabel, now);

      db.prepare(`UPDATE recipients SET read_receipt_confirmed_at = COALESCE(read_receipt_confirmed_at, ?) WHERE id = ?`).run(
        now,
        recipient.id,
      );
    })();

    res.json({ confirmed: true, recipientId: recipient.id, source: sourceLabel, timestamp: now });
  });

  // Explicit bounce / delivery failure recording per recipient
  router.post('/emails/:id/bounce', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const emailId = String(req.params.id || '');
    const body = (req.body || {}) as { recipientId?: string; reason?: string };
    const email = db
      .prepare('SELECT id, subject FROM tracked_emails WHERE id = ? AND user_id = ?')
      .get(emailId, user.uid) as { id: string; subject: string } | undefined;

    if (!email) {
      res.status(404).json({ error: 'Tracked email not found' });
      return;
    }

    const recipient = body.recipientId
      ? (db
          .prepare('SELECT id, recipient_email FROM recipients WHERE id = ? AND email_id = ?')
          .get(String(body.recipientId), emailId) as { id: string; recipient_email: string } | undefined)
      : (db
          .prepare('SELECT id, recipient_email FROM recipients WHERE email_id = ? ORDER BY created_at ASC LIMIT 1')
          .get(emailId) as { id: string; recipient_email: string } | undefined);

    if (!recipient) {
      res.status(404).json({ error: 'No recipient found for email' });
      return;
    }

    const reasonLabel =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 120)
        : 'SMTP Bounce / Delivery Failure';
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare(`
        INSERT INTO tracking_events (
          id, email_id, recipient_id, link_id, event_type, event_timestamp,
          event_classification, user_agent_family, proxy_provider, created_at
        ) VALUES (?, ?, ?, NULL, 'bounce', ?, 'delivery_failure', 'Mail Delivery Subsystem', ?, ?)
      `).run(`evt_${crypto.randomUUID()}`, emailId, recipient.id, now, reasonLabel, now);

      const counts = db
        .prepare(`
          SELECT
            COUNT(*) AS total_recipients,
            SUM(CASE WHEN EXISTS (
              SELECT 1 FROM tracking_events ev WHERE ev.recipient_id = r.id AND ev.event_type = 'bounce'
            ) THEN 1 ELSE 0 END) AS bounced_recipients
          FROM recipients r
          WHERE r.email_id = ?
        `)
        .get(emailId) as { total_recipients: number; bounced_recipients: number };

      if (counts.total_recipients > 0 && counts.bounced_recipients >= counts.total_recipients) {
        db.prepare(`UPDATE tracked_emails SET status = 'Bounced' WHERE id = ?`).run(emailId);
      }
    })();

    createNotificationIfAllowed({
      userId: user.uid,
      emailId,
      eventType: 'tracking_issue',
      title: 'Delivery Bounce Recorded',
      message: `MailPulse: Delivery failure recorded for ${recipient.recipient_email} on "${email.subject}".`,
      dedupeKey: `bounce:${emailId}:${recipient.id}`,
    });

    res.json({ bounced: true, recipientId: recipient.id, reason: reasonLabel, timestamp: now });
  });

  // Revoke tracking for an email or delete record
  router.post('/emails/:id/revoke', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const emailId = String(req.params.id || '');
    const email = db
      .prepare('SELECT id FROM tracked_emails WHERE id = ? AND user_id = ?')
      .get(emailId, user.uid) as { id: string } | undefined;

    if (!email) {
      res.status(404).json({ error: 'Tracked email not found' });
      return;
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`UPDATE tracked_emails SET tracking_enabled = 0, revoked_at = ? WHERE id = ?`).run(now, emailId);
      db.prepare(`UPDATE tracking_tokens SET revoked_at = ? WHERE email_id = ?`).run(now, emailId);
      db.prepare(`UPDATE tracking_links SET revoked_at = ? WHERE email_id = ?`).run(now, emailId);
    })();

    res.json({ revoked: true, revokedAt: now });
  });

  router.delete('/emails/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const emailId = String(req.params.id || '');
    const result = db.prepare('DELETE FROM tracked_emails WHERE id = ? AND user_id = ?').run(emailId, user.uid);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Tracked email not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---------------------------------------------------------------------------
  // Analytics Endpoints
  // ---------------------------------------------------------------------------
  router.get('/analytics/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });

    const days = Math.min(365, Math.max(1, Number(req.query.days || 30)));
    const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const summary = db
      .prepare(`
        SELECT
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
        WHERE te.user_id = ? AND te.sent_at >= ?
      `)
      .get(user.uid, cutoffIso) as {
      total_tracked: number;
      with_open_signals: number;
      with_click_activity: number;
      no_open_signal: number;
    };

    const total = summary.total_tracked || 0;
    const withOpens = summary.with_open_signals || 0;
    const withClicks = summary.with_click_activity || 0;
    const noOpen = summary.no_open_signal || 0;

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    const todayStats = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM tracked_emails WHERE user_id = ? AND sent_at >= ?) AS tracked_today,
          (SELECT COUNT(*) FROM tracking_events ev JOIN tracked_emails te ON te.id = ev.email_id WHERE te.user_id = ? AND ev.event_type = 'pixel_request' AND ev.event_timestamp >= ?) AS opens_today,
          (SELECT COUNT(*) FROM tracking_events ev JOIN tracked_emails te ON te.id = ev.email_id WHERE te.user_id = ? AND ev.event_type = 'link_click' AND ev.event_timestamp >= ?) AS clicks_today
      `)
      .get(user.uid, todayIso, user.uid, todayIso, user.uid, todayIso) as {
      tracked_today: number;
      opens_today: number;
      clicks_today: number;
    };

    res.json({
      totalTrackedEmails: total,
      emailsWithOpenSignals: withOpens,
      emailsWithClickActivity: withClicks,
      noOpenSignalDetected: noOpen,
      openSignalRate: total > 0 ? Math.round((withOpens / total) * 1000) / 10 : 0,
      clickEventRate: total > 0 ? Math.round((withClicks / total) * 1000) / 10 : 0,
      today: todayStats,
    });
  });

  router.get('/analytics/activity', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const days = Math.min(90, Math.max(7, Number(req.query.days || 14)));
    const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const sentByDay = db
      .prepare(`
        SELECT substr(sent_at, 1, 10) AS day, COUNT(*) AS tracked
        FROM tracked_emails
        WHERE user_id = ? AND sent_at >= ?
        GROUP BY substr(sent_at, 1, 10)
      `)
      .all(user.uid, cutoffIso) as Array<{ day: string; tracked: number }>;

    const eventsByDay = db
      .prepare(`
        SELECT
          substr(ev.event_timestamp, 1, 10) AS day,
          SUM(CASE WHEN ev.event_type = 'pixel_request' THEN 1 ELSE 0 END) AS open_signals,
          SUM(CASE WHEN ev.event_type = 'link_click' THEN 1 ELSE 0 END) AS link_clicks,
          SUM(CASE WHEN ev.event_classification IN ('possible_proxy_or_prefetch', 'security_scanner_suspected') THEN 1 ELSE 0 END) AS automated_signals
        FROM tracking_events ev
        JOIN tracked_emails te ON te.id = ev.email_id
        WHERE te.user_id = ? AND ev.event_timestamp >= ?
        GROUP BY substr(ev.event_timestamp, 1, 10)
      `)
      .all(user.uid, cutoffIso) as Array<{
      day: string;
      open_signals: number;
      link_clicks: number;
      automated_signals: number;
    }>;

    const sentMap = new Map(sentByDay.map((d) => [d.day, d.tracked]));
    const eventMap = new Map(eventsByDay.map((d) => [d.day, d]));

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

    const recentEvents = db
      .prepare(`
        SELECT
          ev.id, ev.email_id, ev.event_type, ev.event_timestamp,
          ev.event_classification, ev.user_agent_family, ev.proxy_provider,
          te.subject, te.provider, r.recipient_email, tl.original_url
        FROM tracking_events ev
        JOIN tracked_emails te ON te.id = ev.email_id
        JOIN recipients r ON r.id = ev.recipient_id
        LEFT JOIN tracking_links tl ON tl.id = ev.link_id
        WHERE te.user_id = ?
        ORDER BY ev.event_timestamp DESC
        LIMIT 30
      `)
      .all(user.uid);

    res.json({ daily: series, recentEvents });
  });

  router.get('/analytics/providers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const rows = db
      .prepare(`
        SELECT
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
        GROUP BY te.provider
      `)
      .all(user.uid) as Array<{
      provider: string;
      total_emails: number;
      open_signals: number;
      link_clicks: number;
    }>;

    const map = new Map(rows.map((r) => [r.provider, r]));
    const providers = ['gmail', 'outlook', 'yahoo'].map((p) => ({
      provider: p,
      label: p === 'gmail' ? 'Gmail' : p === 'outlook' ? 'Outlook Web' : 'Yahoo Mail',
      totalEmails: map.get(p)?.total_emails || 0,
      openSignals: map.get(p)?.open_signals || 0,
      linkClicks: map.get(p)?.link_clicks || 0,
    }));

    res.json({ providers });
  });

  // ---------------------------------------------------------------------------
  // Connected Accounts, Settings & Notifications API
  // ---------------------------------------------------------------------------
  router.get('/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });

    const profile = db
      .prepare('SELECT id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at FROM users WHERE id = ?')
      .get(user.uid);
    const preferences = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.uid);
    const notifications = db.prepare('SELECT * FROM notification_settings WHERE user_id = ?').get(user.uid);
    const accounts = db
      .prepare('SELECT * FROM email_accounts WHERE user_id = ? ORDER BY created_at DESC')
      .all(user.uid);

    res.json({ profile, preferences, notifications, accounts });
  });

  router.put('/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });
    const body = req.body as Record<string, unknown>;
    const now = new Date().toISOString();

    const current = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.uid) as Record<string, number | string>;

    const globalTracking = typeof body.global_tracking_enabled === 'boolean' ? Number(body.global_tracking_enabled) : Number(current.global_tracking_enabled);
    const defaultCompose = typeof body.default_compose_tracking === 'boolean' ? Number(body.default_compose_tracking) : Number(current.default_compose_tracking);
    const gmailEnabled = typeof body.gmail_enabled === 'boolean' ? Number(body.gmail_enabled) : Number(current.gmail_enabled);
    const outlookEnabled = typeof body.outlook_enabled === 'boolean' ? Number(body.outlook_enabled) : Number(current.outlook_enabled);
    const yahooEnabled = typeof body.yahoo_enabled === 'boolean' ? Number(body.yahoo_enabled) : Number(current.yahoo_enabled);
    const trackLinks = typeof body.track_links_by_default === 'boolean' ? Number(body.track_links_by_default) : Number(current.track_links_by_default);
    const retentionDays = typeof body.retention_days === 'number'
      ? Math.min(365, Math.max(7, Math.round(body.retention_days)))
      : Number(current.retention_days);

    db.prepare(`
      UPDATE user_preferences
      SET
        global_tracking_enabled = ?,
        default_compose_tracking = ?,
        gmail_enabled = ?,
        outlook_enabled = ?,
        yahoo_enabled = ?,
        track_links_by_default = ?,
        retention_days = ?,
        updated_at = ?
      WHERE user_id = ?
    `).run(globalTracking, defaultCompose, gmailEnabled, outlookEnabled, yahooEnabled, trackLinks, retentionDays, now, user.uid);

    if (typeof body.plan === 'string' && ['starter', 'pro', 'team'].includes(body.plan)) {
      db.prepare('UPDATE users SET plan = ?, updated_at = ? WHERE id = ?').run(body.plan, now, user.uid);
    }

    if (typeof body.display_name === 'string' && body.display_name.trim().length > 0 && body.display_name.trim().length <= 120) {
      db.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?').run(body.display_name.trim(), now, user.uid);
    }

    const updated = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.uid);
    res.json({ preferences: updated });
  });

  router.put('/settings/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });
    const body = req.body as Record<string, unknown>;
    const now = new Date().toISOString();

    const current = db.prepare('SELECT * FROM notification_settings WHERE user_id = ?').get(user.uid) as Record<string, number | string>;
    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

    const openNotif = typeof body.open_notifications === 'boolean' ? Number(body.open_notifications) : Number(current.open_notifications);
    const clickNotif = typeof body.click_notifications === 'boolean' ? Number(body.click_notifications) : Number(current.click_notifications);
    const issueNotif = typeof body.issue_notifications === 'boolean' ? Number(body.issue_notifications) : Number(current.issue_notifications);
    const quietEnabled = typeof body.quiet_hours_enabled === 'boolean' ? Number(body.quiet_hours_enabled) : Number(current.quiet_hours_enabled);
    const quietStart = typeof body.quiet_hours_start === 'string' && timeRegex.test(body.quiet_hours_start) ? body.quiet_hours_start : String(current.quiet_hours_start);
    const quietEnd = typeof body.quiet_hours_end === 'string' && timeRegex.test(body.quiet_hours_end) ? body.quiet_hours_end : String(current.quiet_hours_end);
    const soundEnabled = typeof body.sound_enabled === 'boolean' ? Number(body.sound_enabled) : Number(current.sound_enabled);

    db.prepare(`
      UPDATE notification_settings
      SET
        open_notifications = ?,
        click_notifications = ?,
        issue_notifications = ?,
        quiet_hours_enabled = ?,
        quiet_hours_start = ?,
        quiet_hours_end = ?,
        sound_enabled = ?,
        updated_at = ?
      WHERE user_id = ?
    `).run(openNotif, clickNotif, issueNotif, quietEnabled, quietStart, quietEnd, soundEnabled, now, user.uid);

    const updated = db.prepare('SELECT * FROM notification_settings WHERE user_id = ?').get(user.uid);
    res.json({ notifications: updated });
  });

  router.post('/accounts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    ensureUserRecord({ uid: user.uid, email: user.email, displayName: user.displayName });

    const body = req.body as { provider?: string; email_address?: string; display_name?: string };
    const provider = String(body.provider || '').toLowerCase();
    const emailAddress = String(body.email_address || '').trim().toLowerCase();
    const displayName = String(body.display_name || '').trim().slice(0, 80);

    if (!VALID_PROVIDERS.has(provider)) {
      res.status(400).json({ error: 'Invalid email provider' });
      return;
    }
    if (!EMAIL_REGEX.test(emailAddress) || emailAddress.length > 254) {
      res.status(400).json({ error: 'Valid email address is required' });
      return;
    }

    const id = `acc_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO email_accounts (id, user_id, provider, email_address, display_name, enabled, last_synced_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(user_id, provider, email_address) DO UPDATE SET
        display_name = excluded.display_name,
        enabled = 1,
        updated_at = excluded.updated_at
    `).run(id, user.uid, provider, emailAddress, displayName || emailAddress, now, now, now);

    const accounts = db.prepare('SELECT * FROM email_accounts WHERE user_id = ? ORDER BY created_at DESC').all(user.uid);
    res.status(201).json({ accounts });
  });

  router.patch('/accounts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const accountId = String(req.params.id || '');
    const enabled = Boolean((req.body as { enabled?: boolean }).enabled);
    const now = new Date().toISOString();
    const result = db
      .prepare('UPDATE email_accounts SET enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(enabled ? 1 : 0, now, accountId, user.uid);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Connected account not found' });
      return;
    }
    res.json({ updated: true });
  });

  router.delete('/accounts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const accountId = String(req.params.id || '');
    const result = db.prepare('DELETE FROM email_accounts WHERE id = ? AND user_id = ?').run(accountId, user.uid);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Connected account not found' });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const items = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(user.uid);
    res.json({ notifications: items });
  });

  router.put('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const notificationId = String(req.params.id || '');
    const now = new Date().toISOString();
    const result = db
      .prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?')
      .run(now, notificationId, user.uid);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ read: true, readAt: now });
  });

  router.post('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const now = new Date().toISOString();
    db.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ?').run(now, user.uid);
    res.json({ readAll: true });
  });

  // Download packaged Chrome Extension MV3 bundle (.zip)
  router.get('/extension/download', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const extDistDir = path.resolve(process.cwd(), 'extension', 'dist');
    const manifestFile = path.join(extDistDir, 'manifest.json');
    if (!fs.existsSync(manifestFile)) {
      res.status(404).json({ error: 'Extension bundle not built yet. Run vite build --config extension/vite.config.ts.' });
      return;
    }

    const zipBuffer = createZipFromDirectory(extDistDir);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="mailpulse-chrome-extension.zip"');
    res.send(zipBuffer);
  });

  // Delete all user tracking data (account deletion / GDPR erasure)
  router.delete('/account', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    db.prepare('DELETE FROM users WHERE id = ?').run(user.uid);
    res.json({ deleted: true });
  });

  return router;
}
