import type { ComposeContext, EmailPlatformAdapter } from '../platforms/baseAdapter.ts';
import { GmailAdapter } from '../platforms/gmail/GmailAdapter.ts';
import { OutlookAdapter } from '../platforms/outlook/OutlookAdapter.ts';
import { YahooAdapter } from '../platforms/yahoo/YahooAdapter.ts';
import { extractEligibleLinks, registerTrackedEmail } from '../services/trackingService.ts';
import type { ProviderToggles } from '../types/mailpulse.ts';

function selectAdapterForHost(hostname: string): EmailPlatformAdapter | null {
  if (hostname === 'mail.google.com') return new GmailAdapter();
  if (hostname === 'outlook.live.com' || hostname === 'outlook.office.com') return new OutlookAdapter();
  if (hostname === 'mail.yahoo.com') return new YahooAdapter();
  return null;
}

async function isProviderActive(provider: 'gmail' | 'outlook' | 'yahoo'): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return true;
  const data = await chrome.storage.local.get(['mailpulse_toggles']);
  const toggles = data.mailpulse_toggles as ProviderToggles | undefined;
  if (!toggles) return true;
  if (!toggles.globalTrackingEnabled) return false;
  if (provider === 'gmail') return toggles.gmailEnabled;
  if (provider === 'outlook') return toggles.outlookEnabled;
  return toggles.yahooEnabled;
}

function showInlineNotice(composeRoot: HTMLElement, message: string, isError: boolean): void {
  let banner = composeRoot.querySelector<HTMLElement>('[data-mailpulse-notice="true"]');
  if (!banner) {
    banner = document.createElement('div');
    banner.setAttribute('data-mailpulse-notice', 'true');
    const control = composeRoot.querySelector('[data-mailpulse-control="true"]');
    control?.parentElement?.appendChild(banner);
  }
  if (!banner) return;
  banner.textContent = message;
  banner.style.cssText = `margin-left:8px;font-size:11px;font-weight:500;color:${isError ? '#FCA5A5' : '#86EFAC'};`;
}

async function initContentScript(): Promise<void> {
  const adapter = selectAdapterForHost(window.location.hostname);
  if (!adapter) return;

  const active = await isProviderActive(adapter.provider);
  if (!active) return;

  const prepareTracking = async (composeRoot: HTMLElement, context: ComposeContext): Promise<void> => {
    if (!context.trackingEnabled || context.trackingPrepared) return;

    const editor = adapter.detectEmailEditor(composeRoot);
    if (!editor) {
      showInlineNotice(composeRoot, 'Tracking failed: message body unavailable.', true);
      return;
    }

    const recipients = adapter.detectRecipientFields(composeRoot);
    if (recipients.length === 0) {
      showInlineNotice(composeRoot, 'Tracking armed — enter recipient to attach pixel.', false);
      return;
    }

    const subject = adapter.detectSubjectField(composeRoot) || '(No subject)';
    const links = extractEligibleLinks(editor);

    try {
      const result = await registerTrackedEmail({
        provider: adapter.provider,
        subject,
        recipients,
        links,
        trackingEnabled: true,
      });

      const firstRecipient = result.recipients[0];
      if (!firstRecipient) {
        showInlineNotice(composeRoot, 'Tracking registration returned no tokens.', true);
        return;
      }

      const pixelInserted = adapter.insertTrackingPixel(composeRoot, firstRecipient.pixelUrl);
      if (!pixelInserted) {
        showInlineNotice(composeRoot, 'Pixel insertion could not be verified.', true);
        return;
      }

      adapter.rewriteTrackedLinks(composeRoot, firstRecipient.links);
      context.trackingPrepared = true;
      context.trackedEmailId = result.email.id;
      showInlineNotice(composeRoot, 'Tracking pixel & links embedded.', false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tracking unavailable.';
      showInlineNotice(composeRoot, msg, true);
    }
  };

  const attachToCompose = (composeRoot: HTMLElement) => {
    let activeContext: ComposeContext | null = null;
    let debounceTimer: number | null = null;

    adapter.addTrackingControls(composeRoot, (enabled, context) => {
      activeContext = context;
      if (!enabled) {
        adapter.removeTrackingPixel(composeRoot);
        adapter.restoreTrackedLinks(composeRoot);
        context.trackingPrepared = false;
        context.trackedEmailId = null;
        showInlineNotice(composeRoot, 'Tracking disabled for this draft.', false);
        return;
      }
      // Eagerly embed tracking pixel as soon as user enables tracking so it is present before Send is clicked
      void prepareTracking(composeRoot, context);
    });

    // Re-check recipient fields when user finishes typing a recipient while tracking is enabled
    if (composeRoot.dataset.mailpulseInputBound !== 'true') {
      composeRoot.dataset.mailpulseInputBound = 'true';
      composeRoot.addEventListener('focusout', () => {
        if (activeContext?.trackingEnabled && !activeContext.trackingPrepared) {
          if (debounceTimer) window.clearTimeout(debounceTimer);
          debounceTimer = window.setTimeout(() => {
            if (activeContext) {
              void prepareTracking(composeRoot, activeContext);
            }
          }, 300);
        }
      });
    }

    adapter.detectSendAction(composeRoot, async (context: ComposeContext) => {
      if (!context.trackingEnabled || context.trackingPrepared) return;
      await prepareTracking(composeRoot, context);
    });
  };

  adapter.observeComposeChanges(attachToCompose);
  adapter.handleNavigation(() => {
    adapter.detectComposeWindow().forEach(attachToCompose);
  });
}

void initContentScript();
