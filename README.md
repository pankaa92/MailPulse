# MailPulse — Smart Email Engagement Tracking Platform

MailPulse is a privacy-first email tracking SaaS platform consisting of:

1. **Chrome Manifest V3 Extension** (`extension/`) with independent compose adapters for **Gmail**, **Outlook Web**, and **Yahoo Mail**.
2. **Web Analytics Dashboard & Backend API** (`src/`, `server/`, `server.ts`) secured with **Firebase Authentication** (`verifyIdToken`) and backed by **SQLite / Cloudflare D1** + **Firestore** preference sync.
3. **Cloudflare Workers + D1 Package** (`workers/`) for edge deployment of pixel delivery (`GET /api/track/:token`), link redirect tracking (`GET /api/click/:token`), and REST API endpoints.

---

## Key Safeguards & Signal Methodology

- **Transparent Open Signals**: MailPulse distinguishes between estimated pixel-based open signals, suspected automated/proxy fetches (GoogleImageProxy, YahooMailProxy, Apple MPP, security scanners), and explicit returned read receipts.
- **No Silent Tracking**: Compose tracking is strictly opt-in per email via the inline `[MailPulse] Track Email` toggle. When disabled, no pixel is inserted, no links are rewritten, and no database record is created.
- **Privacy & Security**: Never stores email bodies, attachments, mailbox passwords, or raw recipient IP addresses. Redirect endpoints enforce strict `http:`/`https:` validation and block loopback/private network targets.

---

## REST API Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/verify` | Bearer Token | Verifies Firebase ID token and bootstraps user record |
| `POST` | `/api/emails` | Bearer Token | Registers a tracked email and generates per-recipient pixel & link tokens |
| `GET` | `/api/emails` | Bearer Token | Lists tracked emails with provider, status, date, and search filters |
| `GET` | `/api/emails/:id` | Bearer Token | Returns email details, recipients, tracked links, and chronological events |
| `POST` | `/api/emails/:id/read-receipt` | Bearer Token | Records an explicitly returned read receipt |
| `POST` | `/api/emails/:id/revoke` | Bearer Token | Revokes tracking tokens and links for an email |
| `DELETE` | `/api/emails/:id` | Bearer Token | Permanently deletes a tracked email record |
| `GET` | `/api/track/:token` | Public | Returns a 1x1 transparent GIF with no-cache headers and classifies open signals |
| `GET` | `/api/click/:token` | Public | Validates destination URL, records click/scanner event, and issues 302 redirect |
| `GET` | `/api/analytics/overview` | Bearer Token | Returns KPI summary metrics and today's totals |
| `GET` | `/api/analytics/activity` | Bearer Token | Returns daily time-series activity and recent events |
| `GET` | `/api/analytics/providers` | Bearer Token | Returns engagement breakdown across Gmail, Outlook Web, and Yahoo Mail |
| `GET` | `/api/settings` | Bearer Token | Returns profile, preferences, notification settings, and connected accounts |
| `PUT` | `/api/settings` | Bearer Token | Updates tracking preferences, retention window, and plan |
| `PUT` | `/api/settings/notifications` | Bearer Token | Updates notification types, quiet hours, and sound preferences |
| `GET` | `/api/notifications` | Bearer Token | Lists deduplicated engagement alerts |
| `PUT` | `/api/notifications/:id/read` | Bearer Token | Marks a notification as read |
| `DELETE` | `/api/account` | Bearer Token | Deletes user profile and all tracking history |

---

## Development & Testing

```bash
# Install dependencies
npm install

# Run full-stack dashboard + tracking API server on port 3000
npm run dev

# Run automated tracking engine & security tests
node --test tests/tracking.test.ts

# Typecheck & lint Firestore rules
npm run lint
npm run lint:rules

# Build Chrome Extension MV3 bundle into extension/dist
npx vite build --config extension/vite.config.ts
```

---

## Deployment

### 1. Chrome Extension (Developer Mode / Chrome Web Store)
1. Build the extension bundle: `npx vite build --config extension/vite.config.ts`.
2. Copy `extension/manifest.json` into `extension/dist/manifest.json`.
3. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** pointing to `extension/dist`.
4. For Chrome Web Store submission, include the privacy policy disclosure covering minimal tracking metadata and optional host permissions.

### 2. Cloudflare Workers + D1 Backend
```bash
cd workers
npx wrangler d1 create mailpulse-db
# Update database_id in workers/wrangler.toml
npx wrangler d1 migrations apply mailpulse-db --remote
npx wrangler secret put MAILPULSE_TOKEN_PEPPER
npx wrangler deploy
```

### 3. Cloudflare Pages (Web Dashboard)
```bash
npm run build
npx wrangler pages deploy dist --project-name mailpulse-dashboard
```
