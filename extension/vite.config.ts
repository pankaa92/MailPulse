import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { build as esbuild } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { defineConfig } from 'vite';
import { createZipFromDirectory } from '../server/zip.ts';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function sdRoundedBox(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - r;
}

function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay || 1;
  const h = clamp01((pax * bax + pay * bay) / denom);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function createMailPulseIconPng(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const aa = 4; // 4x4 supersampling for crisp edges at 16px, 48px, and 128px
  const invSamples = 1 / (aa * aa);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < aa; sy += 1) {
        for (let sx = 0; sx < aa; sx += 1) {
          const u = (x + (sx + 0.5) / aa) / size;
          const v = (y + (sy + 0.5) / aa) / size;

          // Rounded square badge
          const badgeDist = sdRoundedBox(u - 0.5, v - 0.5, 0.45, 0.45, 0.14);
          if (badgeDist > 0) {
            continue;
          }

          // Diagonal violet-to-indigo gradient background
          const gradT = clamp01(u * 0.55 + v * 0.65 - 0.1);
          let r = mix(139, 67, gradT);
          let g = mix(92, 56, gradT);
          let b = mix(246, 202, gradT);

          // Subtle top sheen & inner border highlight
          if (v < 0.25) {
            const sheen = (1 - v / 0.25) * 0.12;
            r = mix(r, 255, sheen);
            g = mix(g, 255, sheen);
            b = mix(b, 255, sheen);
          }
          if (badgeDist > -0.025) {
            r = mix(r, 221, 0.28);
            g = mix(g, 214, 0.28);
            b = mix(b, 254, 0.28);
          }

          // Crisp white envelope silhouette
          const envDist = sdRoundedBox(u - 0.48, v - 0.54, 0.27, 0.185, 0.045);
          if (envDist <= 0) {
            r = 255;
            g = 255;
            b = 255;

            // Envelope V-flap fold line
            const flapLeft = sdSegment(u, v, 0.225, 0.375, 0.48, 0.555);
            const flapRight = sdSegment(u, v, 0.735, 0.375, 0.48, 0.555);
            const flapDist = Math.min(flapLeft, flapRight);
            if (flapDist <= 0.022) {
              r = 91;
              g = 33;
              b = 182;
            }
          }

          // Top-right emerald pulse dot with clean separation ring
          const dotDist = Math.hypot(u - 0.74, v - 0.28);
          if (dotDist <= 0.14) {
            if (dotDist <= 0.102) {
              // Bright emerald live-signal dot
              const dotGrad = clamp01((u - 0.64) * 4 + (v - 0.18) * 4);
              r = mix(52, 16, dotGrad);
              g = mix(211, 185, dotGrad);
              b = mix(153, 129, dotGrad);
            } else {
              // Deep violet separation ring
              r = 76;
              g = 29;
              b = 149;
            }
          }

          accR += r;
          accG += g;
          accB += b;
          accA += 255;
        }
      }

      const px = rowStart + 1 + x * 4;
      const alpha = Math.round(accA * invSamples);
      if (alpha === 0) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
      } else {
        const norm = 255 / (accA || 1);
        raw[px] = Math.round(accR * norm);
        raw[px + 1] = Math.round(accG * norm);
        raw[px + 2] = Math.round(accB * norm);
        raw[px + 3] = alpha;
      }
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
    tailwindcss(),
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

        // Generate anti-aliased MailPulse extension PNG icons
        for (const size of [16, 48, 128]) {
          fs.writeFileSync(path.join(distDir, 'icons', `icon-${size}.png`), createMailPulseIconPng(size));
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
