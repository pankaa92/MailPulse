import { useState, type CSSProperties } from 'react';
import {
  STATUS_METADATA,
  formatTooltipText,
  type CanonicalEmailStatus,
  type RecipientStatusInput,
} from '../../shared/emailStatus.ts';

export interface EmailStatusIndicatorProps {
  status: CanonicalEmailStatus;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  recipientEmail?: string | null;
  automatedCount?: number;
  estimatedHumanCount?: number;
  clickCount?: number;
  lastEventAt?: string | null;
  deliverySource?: string | null;
  recipients?: RecipientStatusInput[];
  emailMeta?: { tracking_enabled?: number | boolean | null; revoked_at?: string | null; status?: string | null };
  tooltipSide?: 'top' | 'bottom';
  className?: string;
}

const SIZE_MAP: Record<'sm' | 'md' | 'lg', { icon: number; font: number; gap: number }> = {
  sm: { icon: 14, font: 11, gap: 5 },
  md: { icon: 16, font: 12, gap: 6 },
  lg: { icon: 19, font: 13, gap: 7 },
};

export function StatusGlyph({
  status,
  size = 16,
}: {
  status: CanonicalEmailStatus;
  size?: number;
}) {
  const color = STATUS_METADATA[status].color;

  if (status === 'sent') {
    // Single grey tick
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        style={{ display: 'block', flexShrink: 0 }}
      >
        <path
          d="M4.5 10.5L8.2 14.2L15.8 6.4"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (status === 'delivery_confirmed' || status === 'open_signal_detected') {
    // WhatsApp-inspired overlapping double tick (grey = delivery_confirmed, dark blue = open_signal_detected)
    return (
      <svg
        width={Math.round(size * 1.25)}
        height={size}
        viewBox="0 0 24 20"
        fill="none"
        aria-hidden="true"
        style={{ display: 'block', flexShrink: 0 }}
      >
        <path
          d="M2.5 10.6L6.1 14.2L13.5 6.4"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M8.6 10.6L12.2 14.2L19.8 6.4"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (status === 'link_clicked') {
    // MailPulse purple click indicator (pointer + signal arc)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        style={{ display: 'block', flexShrink: 0 }}
      >
        <path
          d="M6.2 4.4L14.8 9.2L10.6 10.7L9.1 15L6.2 4.4Z"
          fill={color}
          stroke={color}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M13.5 3.2C15.2 4 16.3 5.5 16.7 7.2"
          stroke="#C084FC"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (status === 'bounced') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        style={{ display: 'block', flexShrink: 0 }}
      >
        <circle cx="10" cy="10" r="7.5" stroke={color} strokeWidth="1.8" />
        <path d="M10 6.3V10.8" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <circle cx="10" cy="13.7" r="1" fill={color} />
      </svg>
    );
  }

  // tracking_unavailable
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <circle cx="10" cy="10" r="7.2" stroke={color} strokeWidth="1.7" />
      <path d="M5.6 14.4L14.4 5.6" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function EmailStatusIndicator({
  status,
  size = 'md',
  showLabel = false,
  recipientEmail,
  automatedCount,
  estimatedHumanCount,
  clickCount,
  lastEventAt,
  deliverySource,
  recipients,
  emailMeta,
  tooltipSide = 'top',
  className = '',
}: EmailStatusIndicatorProps) {
  const [hovered, setHovered] = useState(false);
  const meta = STATUS_METADATA[status];
  const dims = SIZE_MAP[size];
  const tooltip = formatTooltipText({
    status,
    recipientEmail,
    automatedCount,
    estimatedHumanCount,
    clickCount,
    lastEventAt,
    deliverySource,
    recipients,
    emailMeta,
  });

  const wrapperStyle: CSSProperties = {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    gap: `${dims.gap}px`,
    verticalAlign: 'middle',
    cursor: 'help',
  };

  const labelStyle: CSSProperties = {
    fontSize: `${dims.font}px`,
    fontWeight: 600,
    color: meta.textColor || meta.color,
    lineHeight: 1.2,
    whiteSpace: 'nowrap',
  };

  const tooltipStyle: CSSProperties = {
    position: 'absolute',
    left: '50%',
    transform: 'translateX(-50%)',
    ...(tooltipSide === 'bottom' ? { top: 'calc(100% + 8px)' } : { bottom: 'calc(100% + 8px)' }),
    zIndex: 60,
    width: '264px',
    padding: '10px 12px',
    borderRadius: '10px',
    backgroundColor: '#0B1120',
    border: '1px solid #334155',
    boxShadow: '0 14px 30px rgba(2, 6, 23, 0.75)',
    color: '#E2E8F0',
    fontSize: '11px',
    lineHeight: 1.45,
    textAlign: 'left',
    pointerEvents: 'none',
    whiteSpace: 'normal',
  };

  return (
    <span
      className={className}
      style={wrapperStyle}
      tabIndex={0}
      role="status"
      aria-label={tooltip.fullText}
      title={tooltip.fullText}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <StatusGlyph status={status} size={dims.icon} />
      {showLabel && <span style={labelStyle}>{meta.label}</span>}

      {hovered && (
        <span role="tooltip" style={tooltipStyle}>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontWeight: 600,
              color: meta.textColor || meta.color,
              marginBottom: '4px',
              fontSize: '12px',
            }}
          >
            <StatusGlyph status={status} size={13} />
            <span>{tooltip.title}</span>
          </span>
          {tooltip.lines.map((line, idx) => (
            <span
              key={idx}
              style={{
                display: 'block',
                color: idx === tooltip.lines.length - 1 ? '#94A3B8' : '#E2E8F0',
                marginTop: idx === 0 ? 0 : '3px',
                fontSize: idx === tooltip.lines.length - 1 ? '10px' : '11px',
              }}
            >
              {line}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
