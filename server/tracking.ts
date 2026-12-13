import crypto from 'node:crypto';
import net from 'node:net';

// Valid 1x1 transparent GIF (43 bytes)
export const TRANSPARENT_PIXEL_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

export function generateTrackingToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashTrackingToken(rawToken: string): string {
  const pepper = process.env.MAILPULSE_TOKEN_PEPPER;
  if (pepper && pepper.length > 0) {
    return crypto.createHmac('sha256', pepper).update(rawToken).digest('hex');
  }
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function isValidTrackingTokenFormat(token: string): boolean {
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

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  } else if (ipVersion === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
  }
  return false;
}

export function sanitizeDestinationUrl(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 2048) return null;
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface SignalClassification {
  classification:
    | 'estimated_human_signal'
    | 'possible_proxy_or_prefetch'
    | 'security_scanner_suspected';
  userAgentFamily: string;
  proxyProvider: string | null;
}

export function classifyPixelRequest(params: {
  userAgent: string;
  sentAtIso: string;
  previousEventIso?: string | null;
  nowMs?: number;
}): SignalClassification {
  const ua = (params.userAgent || '').trim();
  const now = params.nowMs ?? Date.now();
  const sentAtMs = Date.parse(params.sentAtIso);

  if (ua.includes('GoogleImageProxy') || ua.includes('ggpht.com')) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Google Image Proxy',
      proxyProvider: 'Google Image Proxy',
    };
  }

  if (ua.includes('YahooMailProxy')) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Yahoo Mail Proxy',
      proxyProvider: 'Yahoo Mail Proxy',
    };
  }

  if (
    /Proofpoint|Mimecast|Barracuda|Defender|SafeLinks|BingPreview|HeadlessChrome|curl\/|python-requests|Go-http-client|bot|crawler|spider/i.test(
      ua,
    )
  ) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Automated Fetcher / Scanner',
      proxyProvider: 'Security Scanner or Link Prefetch',
    };
  }

  // Apple Mail Privacy Protection often sends minimal generic Mozilla/5.0 UA
  if (ua === 'Mozilla/5.0' || (ua.includes('AppleWebKit') && !ua.includes('Chrome') && !ua.includes('Safari') && !ua.includes('Firefox'))) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: 'Apple Privacy Proxy',
      proxyProvider: 'Apple Mail Privacy Protection',
    };
  }

  // Immediate fetch within 2 seconds of send is commonly a sender-side preview or prefetcher
  if (Number.isFinite(sentAtMs) && now - sentAtMs >= 0 && now - sentAtMs < 2000) {
    return {
      classification: 'possible_proxy_or_prefetch',
      userAgentFamily: extractUaFamily(ua),
      proxyProvider: 'Immediate Send-Time Fetch',
    };
  }

  return {
    classification: 'estimated_human_signal',
    userAgentFamily: extractUaFamily(ua),
    proxyProvider: null,
  };
}

export function classifyClickRequest(params: {
  userAgent: string;
  sentAtIso: string;
  nowMs?: number;
}): SignalClassification {
  const ua = (params.userAgent || '').trim();
  const now = params.nowMs ?? Date.now();
  const sentAtMs = Date.parse(params.sentAtIso);

  if (
    /Proofpoint|Mimecast|Barracuda|Defender|SafeLinks|UrlScan|VirusTotal|HeadlessChrome|curl\/|python-requests|Go-http-client|bot|crawler|spider|facebookexternalhit|Slackbot/i.test(
      ua,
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
      userAgentFamily: extractUaFamily(ua),
      proxyProvider: 'Immediate Pre-Delivery Link Check',
    };
  }

  return {
    classification: 'estimated_human_signal',
    userAgentFamily: extractUaFamily(ua),
    proxyProvider: null,
  };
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

export function isWithinQuietHours(settings: {
  quiet_hours_enabled: number;
  quiet_hours_start: string;
  quiet_hours_end: string;
}): boolean {
  if (!settings.quiet_hours_enabled) return false;
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const [startH, startM] = settings.quiet_hours_start.split(':').map(Number);
  const [endH, endM] = settings.quiet_hours_end.split(':').map(Number);
  const startTotal = startH * 60 + startM;
  const endTotal = endH * 60 + endM;
  if (startTotal <= endTotal) {
    return currentMinutes >= startTotal && currentMinutes < endTotal;
  }
  return currentMinutes >= startTotal || currentMinutes < endTotal;
}
