import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STATUS_METADATA,
  deriveEmailStatus,
  deriveRecipientStatus,
  formatTooltipText,
  type RecipientStatusInput,
} from '../shared/emailStatus.ts';

test('deriveRecipientStatus never assumes sending means delivery or reading', () => {
  const sentOnly: RecipientStatusInput = {
    recipient_email: 'alice@example.com',
    first_open_at: null,
    raw_image_requests: 0,
    click_count: 0,
    read_receipt_confirmed_at: null,
    bounced_at: null,
  };
  assert.equal(deriveRecipientStatus(sentOnly), 'sent');

  const delivered: RecipientStatusInput = {
    ...sentOnly,
    read_receipt_confirmed_at: '2026-12-13T10:00:00.000Z',
  };
  assert.equal(deriveRecipientStatus(delivered), 'delivery_confirmed');

  const opened: RecipientStatusInput = {
    ...delivered,
    first_open_at: '2026-12-13T10:05:00.000Z',
    raw_image_requests: 1,
  };
  assert.equal(deriveRecipientStatus(opened), 'open_signal_detected');

  const clicked: RecipientStatusInput = {
    ...opened,
    click_count: 1,
  };
  assert.equal(deriveRecipientStatus(clicked), 'link_clicked');
});

test('multi-recipient emails derive each recipient status independently', () => {
  const recipients: RecipientStatusInput[] = [
    {
      recipient_email: 'alice@example.com',
      click_count: 2,
      raw_image_requests: 1,
      first_open_at: '2026-12-13T11:00:00.000Z',
      read_receipt_confirmed_at: null,
      bounced_at: null,
    },
    {
      recipient_email: 'bob@example.com',
      click_count: 0,
      raw_image_requests: 0,
      first_open_at: null,
      read_receipt_confirmed_at: '2026-12-13T10:50:00.000Z',
      bounced_at: null,
    },
    {
      recipient_email: 'charlie@example.com',
      click_count: 0,
      raw_image_requests: 0,
      first_open_at: null,
      read_receipt_confirmed_at: null,
      bounced_at: '2026-12-13T10:45:00.000Z',
    },
    {
      recipient_email: 'dana@example.com',
      click_count: 0,
      raw_image_requests: 0,
      first_open_at: null,
      read_receipt_confirmed_at: null,
      bounced_at: null,
    },
  ];

  const meta = { tracking_enabled: 1, revoked_at: null, status: 'Bounced' };
  assert.equal(deriveRecipientStatus(recipients[0], meta), 'link_clicked');
  assert.equal(deriveRecipientStatus(recipients[1], meta), 'delivery_confirmed');
  assert.equal(deriveRecipientStatus(recipients[2], meta), 'bounced');
  assert.equal(deriveRecipientStatus(recipients[3], meta), 'sent');

  assert.equal(deriveEmailStatus({ tracking_enabled: 1, recipients }), 'link_clicked');
});

test('deriveEmailStatus returns tracking_unavailable when tracking is disabled or revoked', () => {
  assert.equal(deriveEmailStatus({ tracking_enabled: 0, click_events: 5 }), 'tracking_unavailable');
  assert.equal(
    deriveEmailStatus({ tracking_enabled: 1, revoked_at: '2026-12-13T12:00:00.000Z', raw_image_requests: 3 }),
    'tracking_unavailable',
  );
});

test('formatTooltipText includes accuracy disclaimers and proxy/human signal counts', () => {
  const openTooltip = formatTooltipText({
    status: 'open_signal_detected',
    automatedCount: 2,
    estimatedHumanCount: 1,
    recipientEmail: 'alice@example.com',
  });
  assert.equal(openTooltip.title, STATUS_METADATA.open_signal_detected.label);
  assert.match(openTooltip.fullText, /does not prove a human read the email/i);
  assert.match(openTooltip.fullText, /1 estimated human, 2 automated\/proxy/i);

  const sentTooltip = formatTooltipText({ status: 'sent' });
  assert.match(sentTooltip.fullText, /Sending does not confirm recipient delivery/i);
});

test('STATUS_METADATA maps sent/delivery to grey, open signal to dark blue, and link click to purple', () => {
  assert.equal(STATUS_METADATA.sent.color, '#94A3B8');
  assert.equal(STATUS_METADATA.delivery_confirmed.color, '#94A3B8');
  assert.equal(STATUS_METADATA.open_signal_detected.color, '#2563EB');
  assert.equal(STATUS_METADATA.link_clicked.color, '#A855F7');
});
