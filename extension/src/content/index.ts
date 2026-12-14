import { clearSentBadges, type ComposeContext, type EmailPlatformAdapter } from '../platforms/baseAdapter.ts';
import { GmailAdapter } from '../platforms/gmail/GmailAdapter.ts';
import { OutlookAdapter } from '../platforms/outlook/OutlookAdapter.ts';
import { YahooAdapter } from '../platforms/yahoo/YahooAdapter.ts';
import { extractEligibleLinks, registerTrackedEmail } from '../services/trackingService.ts';
import type { ExtensionTrackedEmailSummary, ProviderToggles } from '../types/mailpulse.ts';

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

async function getCachedTrackedEmails(): Promise<ExtensionTrackedEmailSummary[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return [];
  const data = await chrome.storage.local.get(['mailpulse_recent_emails']);
  return Array.isArray(data.mailpulse_recent_emails)
    ? (data.mailpulse_recent_emails as ExtensionTrackedEmailSummary[])
    : [];
}

function requestFreshTrackedEmails(): Promise<ExtensionTrackedEmailSummary[] | null> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: 'MAILPULSE_FETCH_TRACKED_EMAILS' },
      (res: { ok?: boolean; emails?: ExtensionTrackedEmailSummary[] } | undefined) => {
        if (chrome.runtime.lastError || !res?.ok || !Array.isArray(res.emails)) {
          resolve(null);
          return;
        }
        resolve(res.emails);
      },
    );
  });
}

async function initContentScript(): Promise<void> {
  const adapter = selectAdapterForHost(window.location.hostname);
  if (!adapter) return;

  const active = await isProviderActive(adapter.provider);
  if (!active) return;

  let cachedEmails: ExtensionTrackedEmailSummary[] = await getCachedTrackedEmails();
  let lastFetchMs = 0;
  let sentTimer: number | null = null;

  const refreshAndAnnotateSentFolder = async (forceFetch = false) => {
    if (!adapter.isSentFolderView()) {
      clearSentBadges(document);
      return;
    }

    adapter.annotateSentFolderRows(cachedEmails);

    const now = Date.now();
    if (forceFetch || now - lastFetchMs > 20_000) {
      lastFetchMs = now;
      const fresh = await requestFreshTrackedEmails();
      if (fresh) {
        cachedEmails = fresh;
        adapter.annotateSentFolderRows(cachedEmails);
      }
    }
  };

  const scheduleSentAnnotation = (forceFetch = false) => {
    if (sentTimer) window.clearTimeout(sentTimer);
    sentTimer = window.setTimeout(() => {
      void refreshAndAnnotateSentFolder(forceFetch);
    }, 250);
  };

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
      void requestFreshTrackedEmails().then((fresh) => {
        if (fresh) {
          cachedEmails = fresh;
          scheduleSentAnnotation(false);
        }
      });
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
    scheduleSentAnnotation(true);
  });

  // Initial Sent folder scan & DOM observer for dynamic list loading/scrolling
  void refreshAndAnnotateSentFolder(true);

  const sentObserver = new MutationObserver((mutations) => {
    const relevant = mutations.some((m) => {
      const targetEl = m.target instanceof HTMLElement ? m.target : m.target.parentElement;
      return Boolean(targetEl && !targetEl.closest('[data-mailpulse-sent-badge], [data-mailpulse-tooltip]'));
    });
    if (relevant && adapter.isSentFolderView()) {
      scheduleSentAnnotation(false);
    }
  });
  sentObserver.observe(document.body, { childList: true, subtree: true });

  // Live update Sent folder badges whenever background polling syncs new open/click/delivery/bounce events
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.mailpulse_recent_emails) {
        const next = changes.mailpulse_recent_emails.newValue;
        if (Array.isArray(next)) {
          cachedEmails = next as ExtensionTrackedEmailSummary[];
          if (adapter.isSentFolderView()) {
            adapter.annotateSentFolderRows(cachedEmails);
          }
        }
      }
    });
  }

  // Periodic live refresh while Sent folder stays open
  window.setInterval(() => {
    if (adapter.isSentFolderView()) {
      void refreshAndAnnotateSentFolder(true);
    }
  }, 30_000);
}

void initContentScript();
