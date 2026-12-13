import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Scoped CORS: public tracking routes allow image/link requests from email clients;
  // authenticated API routes restrict origins to APP_URL, localhost, or configured Chrome extension IDs.
  const allowedExtensionIds = (process.env.ALLOWED_EXTENSION_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const isPublicTracking = req.path.startsWith('/api/track/') || req.path.startsWith('/api/click/');
    if (!isPublicTracking && origin) {
      const appUrl = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL.replace(/\/+$/, '')
        : null;
      const isAllowedOrigin =
        origin === 'http://localhost:3000' ||
        origin === 'http://127.0.0.1:3000' ||
        (appUrl && origin === appUrl) ||
        origin.endsWith('.run.app') ||
        (origin.startsWith('chrome-extension://') &&
          (allowedExtensionIds.length === 0 || allowedExtensionIds.some((id) => origin === `chrome-extension://${id}`)));

      if (isAllowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));
  app.use('/api', createApiRouter());

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MailPulse server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MailPulse server:', err);
  process.exit(1);
});
