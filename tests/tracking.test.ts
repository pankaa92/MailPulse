import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyClickRequest,
  classifyPixelRequest,
  generateTrackingToken,
  hashTrackingToken,
  isValidTrackingTokenFormat,
  sanitizeDestinationUrl,
} from '../server/tracking.ts';

test('tracking tokens are unguessable and produce deterministic SHA-256 hashes', () => {
  const t1 = generateTrackingToken();
  const t2 = generateTrackingToken();
  assert.notEqual(t1, t2);
  assert.equal(isValidTrackingTokenFormat(t1), true);
  assert.equal(hashTrackingToken(t1), hashTrackingToken(t1));
  assert.notEqual(hashTrackingToken(t1), t1);
});

test('sanitizeDestinationUrl blocks open redirects, javascript: URIs, and private/loopback targets', () => {
  assert.equal(sanitizeDestinationUrl('https://example.com/pricing?ref=mailpulse'), 'https://example.com/pricing?ref=mailpulse');
  assert.equal(sanitizeDestinationUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeDestinationUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeDestinationUrl('http://localhost:3000/admin'), null);
  assert.equal(sanitizeDestinationUrl('http://127.0.0.1/secret'), null);
  assert.equal(sanitizeDestinationUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(sanitizeDestinationUrl('http://10.0.0.5/internal'), null);
});

test('classifyPixelRequest separates GoogleImageProxy, YahooMailProxy, and scanners from human signals', () => {
  const sentAt = new Date(Date.now() - 60_000).toISOString();

  const google = classifyPixelRequest({
    userAgent: 'Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)',
    sentAtIso: sentAt,
  });
  assert.equal(google.classification, 'possible_proxy_or_prefetch');
  assert.equal(google.proxyProvider, 'Google Image Proxy');

  const yahoo = classifyPixelRequest({
    userAgent: 'Mozilla/5.0 YahooMailProxy',
    sentAtIso: sentAt,
  });
  assert.equal(yahoo.classification, 'possible_proxy_or_prefetch');

  const human = classifyPixelRequest({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36',
    sentAtIso: sentAt,
  });
  assert.equal(human.classification, 'estimated_human_signal');
});

test('classifyClickRequest flags security link scanners', () => {
  const sentAt = new Date(Date.now() - 60_000).toISOString();

  const scanner = classifyClickRequest({
    userAgent: 'Mozilla/5.0 Proofpoint URL Defense',
    sentAtIso: sentAt,
  });
  assert.equal(scanner.classification, 'security_scanner_suspected');

  const human = classifyClickRequest({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
    sentAtIso: sentAt,
  });
  assert.equal(human.classification, 'estimated_human_signal');
});
