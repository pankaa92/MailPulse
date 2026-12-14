import {
  clearSentBadges,
  extractEmailsFromText,
  injectPixelIntoEditor,
  matchTrackedEmailForRow,
  queryAllMatches,
  queryFirstMatch,
  removePixelFromEditor,
  restoreEditorLinks,
  rewriteEditorLinks,
  upsertSentBadgeInRow,
  type ComposeContext,
  type EmailPlatformAdapter,
} from '../baseAdapter.ts';
import type { ExtensionTrackedEmailSummary } from '../../types/mailpulse.ts';

const YAHOO_COMPOSE_SELECTORS = [
  'div[data-test-id="compose-styler"]',
  'div[data-test-id="compose-editor-container"]',
  'div[role="main"] form',
];

const YAHOO_EDITOR_SELECTORS = [
  'div[data-test-id="rte"][contenteditable="true"]',
  'div[aria-label="Message body"][contenteditable="true"]',
  'div[role="textbox"][contenteditable="true"]',
];

const YAHOO_RECIPIENT_SELECTORS = [
  'input[id="message-to-field"]',
  'input[data-test-id="compose-header-field-to-input"]',
  'div[data-test-id="pill-text"]',
];

const YAHOO_SUBJECT_SELECTORS = [
  'input[data-test-id="compose-subject"]',
  'input[aria-label="Subject"]',
  'input[placeholder="Subject"]',
];

const YAHOO_SEND_SELECTORS = [
  'button[data-test-id="compose-send-button"]',
  'button[title="Send this email"]',
  'button[aria-label="Send"]',
];

export class YahooAdapter implements EmailPlatformAdapter {
  public readonly provider = 'yahoo' as const;
  private contexts = new WeakMap<HTMLElement, ComposeContext>();

  public detectComposeWindow(): HTMLElement[] {
    return queryAllMatches(document, YAHOO_COMPOSE_SELECTORS).filter((el) =>
      Boolean(this.detectEmailEditor(el)),
    );
  }

  public detectRecipientFields(composeRoot: HTMLElement): string[] {
    const collected = new Set<string>();
    const fields = queryAllMatches(composeRoot, YAHOO_RECIPIENT_SELECTORS);
    for (const el of fields) {
      if (el instanceof HTMLInputElement) {
        extractEmailsFromText(el.value).forEach((e) => collected.add(e));
      } else if (el.textContent) {
        extractEmailsFromText(el.textContent).forEach((e) => collected.add(e));
      }
    }
    return Array.from(collected);
  }

  public detectSubjectField(composeRoot: HTMLElement): string {
    const input = queryFirstMatch(composeRoot, YAHOO_SUBJECT_SELECTORS);
    return input instanceof HTMLInputElement ? input.value.trim() : '';
  }

  public detectEmailEditor(composeRoot: HTMLElement): HTMLElement | null {
    return queryFirstMatch(composeRoot, YAHOO_EDITOR_SELECTORS);
  }

  public insertTrackingPixel(composeRoot: HTMLElement, pixelUrl: string): boolean {
    const editor = this.detectEmailEditor(composeRoot);
    if (!editor) return false;
    return injectPixelIntoEditor(editor, pixelUrl);
  }

  public removeTrackingPixel(composeRoot: HTMLElement): void {
    removePixelFromEditor(this.detectEmailEditor(composeRoot));
  }

  public rewriteTrackedLinks(
    composeRoot: HTMLElement,
    linkMappings: Array<{ originalUrl: string; clickUrl: string }>,
  ): number {
    const editor = this.detectEmailEditor(composeRoot);
    if (!editor) return 0;
    return rewriteEditorLinks(editor, linkMappings);
  }

  public restoreTrackedLinks(composeRoot: HTMLElement): void {
    restoreEditorLinks(this.detectEmailEditor(composeRoot));
  }

  public addTrackingControls(
    composeRoot: HTMLElement,
    onToggle: (enabled: boolean, context: ComposeContext) => void,
  ): HTMLElement | null {
    if (composeRoot.querySelector('[data-mailpulse-control="true"]')) {
      return composeRoot.querySelector<HTMLElement>('[data-mailpulse-control="true"]');
    }

    const editor = this.detectEmailEditor(composeRoot);
    const context: ComposeContext = {
      id: `yh_${Math.random().toString(36).slice(2, 10)}`,
      root: composeRoot,
      isReplyOrForward: Boolean(composeRoot.querySelector('[data-test-id*="reply" i]')),
      trackingEnabled: false,
      trackingPrepared: false,
      trackedEmailId: null,
      lastError: editor ? null : 'Yahoo compose editor unavailable.',
    };
    this.contexts.set(composeRoot, context);

    const bar = document.createElement('div');
    bar.setAttribute('data-mailpulse-control', 'true');
    bar.style.cssText =
      'display:inline-flex;align-items:center;gap:8px;padding:4px 10px;margin:4px 0;border-radius:8px;background:#0F172A;border:1px solid #1E293B;color:#E2E8F0;font-family:system-ui,sans-serif;font-size:12px;';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = editor ? 'MailPulse: Track Email (Off)' : 'MailPulse: Unavailable';
    btn.disabled = !editor;
    btn.style.cssText =
      'padding:2px 8px;border-radius:6px;border:1px solid #334155;background:#1E293B;color:#CBD5E1;cursor:pointer;font-size:11px;font-weight:600;';

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      context.trackingEnabled = !context.trackingEnabled;
      btn.textContent = context.trackingEnabled ? 'MailPulse: Tracking On' : 'MailPulse: Track Email (Off)';
      btn.style.background = context.trackingEnabled ? '#14532D' : '#1E293B';
      btn.style.borderColor = context.trackingEnabled ? '#16A34A' : '#334155';
      onToggle(context.trackingEnabled, context);
    });

    bar.appendChild(btn);
    if (editor?.parentElement) {
      editor.parentElement.insertBefore(bar, editor);
      return bar;
    }
    return null;
  }

  public detectSendAction(
    composeRoot: HTMLElement,
    onBeforeSend: (context: ComposeContext) => Promise<void>,
  ): void {
    if (composeRoot.dataset.mailpulseSendBound === 'true') return;
    composeRoot.dataset.mailpulseSendBound = 'true';

    const sendBtn = queryFirstMatch(composeRoot, YAHOO_SEND_SELECTORS);
    if (sendBtn) {
      sendBtn.addEventListener(
        'mousedown',
        () => {
          const ctx = this.contexts.get(composeRoot);
          if (ctx?.trackingEnabled) {
            void onBeforeSend(ctx);
          }
        },
        { capture: true },
      );
    }

    composeRoot.addEventListener(
      'keydown',
      (evt: KeyboardEvent) => {
        if ((evt.ctrlKey || evt.metaKey) && evt.key === 'Enter') {
          const ctx = this.contexts.get(composeRoot);
          if (ctx?.trackingEnabled) {
            void onBeforeSend(ctx);
          }
        }
      },
      { capture: true },
    );
  }

  public observeComposeChanges(onComposeFound: (composeRoot: HTMLElement) => void): () => void {
    const scan = () => this.detectComposeWindow().forEach(onComposeFound);
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }

  public handleNavigation(onNavigate: () => void): () => void {
    window.addEventListener('popstate', onNavigate);
    return () => window.removeEventListener('popstate', onNavigate);
  }

  public isSentFolderView(): boolean {
    const path = window.location.pathname.toLowerCase();
    if (path.includes('/sent') || path.includes('folder/sent')) return true;
    const sentFolder = document.querySelector<HTMLElement>(
      '[data-test-folder-name="Sent"][aria-current="page"], [data-test-folder-name="Sent"][aria-selected="true"]',
    );
    return Boolean(sentFolder);
  }

  public annotateSentFolderRows(emails: ExtensionTrackedEmailSummary[]): number {
    if (!this.isSentFolderView()) {
      clearSentBadges(document);
      return 0;
    }

    const rows = queryAllMatches(document, [
      '[data-test-id="message-list-item"]',
      'a[data-test-id*="message-row"]',
      'li[data-test-id*="message"]',
    ]);
    let annotated = 0;

    for (const row of rows) {
      const subjectEl = queryFirstMatch(row, [
        '[data-test-id="message-subject"]',
        'span[data-test-id*="subject"]',
        'span[title]',
      ]);
      if (!subjectEl || !subjectEl.parentElement) continue;
      const subjectText = (subjectEl.getAttribute('title') || subjectEl.textContent || '').trim();
      const matched = matchTrackedEmailForRow(emails, subjectText, row.textContent || '', 'yahoo');
      if (!matched) continue;

      upsertSentBadgeInRow(row, subjectEl.parentElement, subjectEl, matched);
      annotated += 1;
    }

    return annotated;
  }
}
