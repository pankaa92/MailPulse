import {
  STATUS_METADATA,
  deriveEmailStatus,
  deriveRecipientStatus,
  formatTooltipText,
  type CanonicalEmailStatus,
  type RecipientStatusInput,
} from '../../../shared/emailStatus.ts';
import type { ExtensionTrackedEmailSummary } from '../types/mailpulse.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgPath(d: string, attrs: Record<string, string>): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  for (const [key, value] of Object.entries(attrs)) {
    path.setAttribute(key, value);
  }
  return path;
}

export function createStatusSvgElement(status: CanonicalEmailStatus, size = 15): SVGSVGElement {
  const color = STATUS_METADATA[status].color;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';
  svg.style.flexShrink = '0';

  if (status === 'sent') {
    svg.setAttribute('width', String(size));
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.appendChild(
      createSvgPath('M4.5 10.5L8.2 14.2L15.8 6.4', {
        stroke: color,
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    return svg;
  }

  if (status === 'delivery_confirmed' || status === 'open_signal_detected') {
    svg.setAttribute('width', String(Math.round(size * 1.25)));
    svg.setAttribute('viewBox', '0 0 24 20');
    svg.appendChild(
      createSvgPath('M2.5 10.6L6.1 14.2L13.5 6.4', {
        stroke: color,
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    svg.appendChild(
      createSvgPath('M8.6 10.6L12.2 14.2L19.8 6.4', {
        stroke: color,
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    return svg;
  }

  if (status === 'link_clicked') {
    svg.setAttribute('width', String(size));
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.appendChild(
      createSvgPath('M6.2 4.4L14.8 9.2L10.6 10.7L9.1 15L6.2 4.4Z', {
        fill: color,
        stroke: color,
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
      }),
    );
    svg.appendChild(
      createSvgPath('M13.5 3.2C15.2 4 16.3 5.5 16.7 7.2', {
        stroke: '#C084FC',
        'stroke-width': '1.6',
        'stroke-linecap': 'round',
      }),
    );
    return svg;
  }

  if (status === 'bounced') {
    svg.setAttribute('width', String(size));
    svg.setAttribute('viewBox', '0 0 20 20');
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '10');
    circle.setAttribute('cy', '10');
    circle.setAttribute('r', '7.5');
    circle.setAttribute('stroke', color);
    circle.setAttribute('stroke-width', '1.8');
    svg.appendChild(circle);
    svg.appendChild(
      createSvgPath('M10 6.3V10.8', {
        stroke: color,
        'stroke-width': '2',
        'stroke-linecap': 'round',
      }),
    );
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('cx', '10');
    dot.setAttribute('cy', '13.7');
    dot.setAttribute('r', '1');
    dot.setAttribute('fill', color);
    svg.appendChild(dot);
    return svg;
  }

  svg.setAttribute('width', String(size));
  svg.setAttribute('viewBox', '0 0 20 20');
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '10');
  circle.setAttribute('cy', '10');
  circle.setAttribute('r', '7.2');
  circle.setAttribute('stroke', color);
  circle.setAttribute('stroke-width', '1.7');
  svg.appendChild(circle);
  svg.appendChild(
    createSvgPath('M5.6 14.4L14.4 5.6', {
      stroke: color,
      'stroke-width': '1.7',
      'stroke-linecap': 'round',
    }),
  );
  return svg;
}

let activePopover: HTMLElement | null = null;

function hideFloatingTooltip(): void {
  if (activePopover && activePopover.isConnected) {
    activePopover.remove();
  }
  activePopover = null;
}

function showFloatingTooltip(anchor: HTMLElement, status: CanonicalEmailStatus, title: string, lines: string[]): void {
  hideFloatingTooltip();
  const rect = anchor.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.setAttribute('data-mailpulse-tooltip', 'true');
  pop.setAttribute('role', 'tooltip');
  pop.style.cssText = [
    'position:fixed',
    'z-index:2147483647',
    'width:270px',
    'padding:10px 12px',
    'border-radius:10px',
    'background:#0B1120',
    'border:1px solid #334155',
    'box-shadow:0 16px 32px rgba(2,6,23,0.78)',
    'color:#E2E8F0',
    'font-family:system-ui,-apple-system,sans-serif',
    'font-size:11px',
    'line-height:1.45',
    'pointer-events:none',
  ].join(';');

  const topPos = rect.top > 180 ? rect.top - 10 : rect.bottom + 8;
  const leftPos = Math.min(Math.max(12, rect.left - 80), window.innerWidth - 284);
  pop.style.left = `${leftPos}px`;
  if (rect.top > 180) {
    pop.style.bottom = `${window.innerHeight - topPos}px`;
  } else {
    pop.style.top = `${topPos}px`;
  }

  const header = document.createElement('div');
  header.style.cssText = `display:flex;align-items:center;gap:6px;font-weight:600;color:${STATUS_METADATA[status].color};margin-bottom:4px;font-size:12px;`;
  header.appendChild(createStatusSvgElement(status, 13));
  const titleSpan = document.createElement('span');
  titleSpan.textContent = title;
  header.appendChild(titleSpan);
  pop.appendChild(header);

  lines.forEach((line, idx) => {
    const p = document.createElement('div');
    p.textContent = line;
    p.style.marginTop = idx === 0 ? '0px' : '3px';
    p.style.color = idx === lines.length - 1 ? '#94A3B8' : '#E2E8F0';
    p.style.fontSize = idx === lines.length - 1 ? '10px' : '11px';
    pop.appendChild(p);
  });

  document.body.appendChild(pop);
  activePopover = pop;
}

export function computeEmailSignature(email: ExtensionTrackedEmailSummary): string {
  const recSig = (email.recipients || [])
    .map((r) => `${r.recipient_email}:${r.click_count}:${r.raw_image_requests}:${r.read_receipt_confirmed_at || ''}:${r.bounced_at || ''}`)
    .join('|');
  return `${email.id}:${email.status}:${email.revoked_at || ''}:${email.click_events}:${email.raw_image_requests}:${email.delivery_confirmed_count || 0}:${email.bounce_count || 0}:${recSig}`;
}

export function createSentRowStatusBadge(email: ExtensionTrackedEmailSummary): HTMLElement {
  const status = deriveEmailStatus(email);
  const recipients: RecipientStatusInput[] = email.recipients || [];
  const tooltip = formatTooltipText({
    status,
    automatedCount: email.automated_requests,
    estimatedHumanCount: email.estimated_human_opens,
    clickCount: email.click_events,
    lastEventAt: email.last_open_at,
    deliverySource: email.delivery_source,
    recipients,
    emailMeta: {
      tracking_enabled: email.tracking_enabled,
      revoked_at: email.revoked_at,
      status: email.status,
    },
  });

  const badge = document.createElement('span');
  badge.setAttribute('data-mailpulse-sent-badge', 'true');
  badge.setAttribute('data-mailpulse-email-id', email.id);
  badge.setAttribute('data-mailpulse-sig', computeEmailSignature(email));
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-label', tooltip.fullText);
  badge.title = tooltip.fullText;
  badge.style.cssText = [
    'display:inline-flex',
    'align-items:center',
    'gap:4px',
    'padding:2px 6px',
    'margin-right:6px',
    'border-radius:6px',
    `background:${STATUS_METADATA[status].accentBg}`,
    'border:1px solid rgba(148,163,184,0.22)',
    'vertical-align:middle',
    'cursor:help',
    'flex-shrink:0',
  ].join(';');

  if (recipients.length > 1) {
    // Show up to 3 independent recipient glyphs compactly when multiple recipients exist
    const slice = recipients.slice(0, 3);
    slice.forEach((rec) => {
      const rStatus = deriveRecipientStatus(rec, {
        tracking_enabled: email.tracking_enabled,
        revoked_at: email.revoked_at,
        status: email.status,
      });
      badge.appendChild(createStatusSvgElement(rStatus, 13));
    });
    if (recipients.length > 3) {
      const more = document.createElement('span');
      more.textContent = `+${recipients.length - 3}`;
      more.style.cssText = 'font-size:10px;font-weight:600;color:#94A3B8;font-family:system-ui,sans-serif;';
      badge.appendChild(more);
    }
  } else {
    badge.appendChild(createStatusSvgElement(status, 14));
  }

  badge.addEventListener('mouseenter', () => {
    showFloatingTooltip(badge, status, tooltip.title, tooltip.lines);
  });
  badge.addEventListener('mouseleave', () => {
    hideFloatingTooltip();
  });

  return badge;
}
