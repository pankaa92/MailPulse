import react from '@vitejs/plugin-react';
import { build as esbuild } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { defineConfig } from 'vite';
import { createZipFromDirectory } from '../server/zip.ts';

function createSolidPng(size: number, r: number, g: number, b: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcVal = crc32(Buffer.concat([typeBuf, data])) >>> 0;
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crcVal, 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export default defineConfig({
  root: path.resolve(import.meta.dirname),
  plugins: [
    react(),
    {
      name: 'emit-chrome-mv3-assets',
      async closeBundle(error?: Error) {
        if (error) return;
        const extRoot = path.resolve(import.meta.dirname);
        const distDir = path.resolve(extRoot, 'dist');
        fs.mkdirSync(path.join(distDir, 'icons'), { recursive: true });
        fs.mkdirSync(path.join(distDir, 'src', 'background'), { recursive: true });
        fs.mkdirSync(path.join(distDir, 'src', 'content'), { recursive: true });

        // Bundle background service worker and content script as self-contained files
        await Promise.all([
          esbuild({
            entryPoints: [path.join(extRoot, 'src', 'background', 'service-worker.ts')],
            bundle: true,
            format: 'esm',
            platform: 'browser',
            target: 'chrome120',
            outfile: path.join(distDir, 'src', 'background', 'service-worker.js'),
          }),
          esbuild({
            entryPoints: [path.join(extRoot, 'src', 'content', 'index.ts')],
            bundle: true,
            format: 'iife',
            platform: 'browser',
            target: 'chrome120',
            outfile: path.join(distDir, 'src', 'content', 'index.js'),
          }),
        ]);

        // Generate valid extension PNG icons
        for (const size of [16, 48, 128]) {
          fs.writeFileSync(path.join(distDir, 'icons', `icon-${size}.png`), createSolidPng(size, 124, 58, 237));
        }

        // Write production manifest.json pointing to compiled .js files
        const rawManifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8')) as {
          host_permissions?: string[];
          [k: string]: unknown;
        };

        const prodManifest = {
          ...rawManifest,
          icons: {
            '16': 'icons/icon-16.png',
            '48': 'icons/icon-48.png',
            '128': 'icons/icon-128.png',
          },
          host_permissions: [
            ...(rawManifest.host_permissions || []),
            'https://*.run.app/*',
            'https://*.workers.dev/*',
            'https://*.pages.dev/*',
            'https://securetoken.googleapis.com/*',
            'http://localhost:3000/*',
          ],
          background: {
            service_worker: 'src/background/service-worker.js',
            type: 'module',
          },
          content_scripts: [
            {
              matches: [
                'https://mail.google.com/*',
                'https://outlook.live.com/*',
                'https://outlook.office.com/*',
                'https://mail.yahoo.com/*',
              ],
              js: ['src/content/index.js'],
              run_at: 'document_idle',
            },
          ],
        };

        fs.writeFileSync(path.join(distDir, 'manifest.json'), JSON.stringify(prodManifest, null, 2));

        // Package zip into main web dist/ so Cloudflare Workers/Pages can serve it without runtime fs
        const webDistDir = path.resolve(extRoot, '..', 'dist');
        if (fs.existsSync(webDistDir)) {
          fs.writeFileSync(
            path.join(webDistDir, 'mailpulse-chrome-extension.zip'),
            createZipFromDirectory(distDir),
          );
        }
      },
    },
  ],
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: path.resolve(import.meta.dirname, 'popup.html'),
        settings: path.resolve(import.meta.dirname, 'settings.html'),
      },
    },
  },
});
