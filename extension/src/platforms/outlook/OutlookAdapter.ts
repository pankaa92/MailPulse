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

const OUTLOOK_COMPOSE_SELECTORS = [
  'div[aria-label*="Message body" i]',
  'div[data-testid="ComposeContainer"]',
  'div[role="region"][aria-label*="Compose" i]',
  'div.composeWrapper',
];

const OUTLOOK_EDITOR_SELECTORS = [
  'div[role="textbox"][aria-label*="Message body" i][contenteditable="true"]',
  'div[aria-multiline="true"][contenteditable="true"]',
  'div.dFCbN[contenteditable="true"]',
];

const OUTLOOK_RECIPIENT_SELECTORS = [
  'div[aria-label="To"] span',
  'div[aria-label*="To" i] input',
  'div[data-testid="ToLine"] span',
  'span[class*="recipient" i]',
];

const OUTLOOK_SUBJECT_SELECTORS = [
  'input[aria-label*="Add a subject" i]',
  'input[aria-label="Subject"]',
  'input[placeholder*="Add a subject" i]',
];

const OUTLOOK_SEND_SELECTORS = [
  'button[aria-label="Send"]',
  'button[data-testid="ComposeSendButton"]',
  'button[title*="Send" i]',
];

export class OutlookAdapter implements EmailPlatformAdapter {
  public readonly provider = 'outlook' as const;
  private contexts = new WeakMap<HTMLElement, ComposeContext>();

  public detectComposeWindow(): HTMLElement[] {
    const candidates = queryAllMatches(document, OUTLOOK_COMPOSE_SELECTORS);
    return candidates.filter((el) => Boolean(this.detectEmailEditor(el) || el.matches('[contenteditable="true"]')));
  }

  public detectRecipientFields(composeRoot: HTMLElement): string[] {
    const scope = composeRoot.closest('div[role="region"], div[data-testid="ComposeContainer"]') || document;
    const fields = queryAllMatches(scope, OUTLOOK_RECIPIENT_SELECTORS);
    const collected = new Set<string>();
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
    const scope = composeRoot.closest('div[role="region"], div[data-testid="ComposeContainer"]') || document;
    const input = queryFirstMatch(scope, OUTLOOK_SUBJECT_SELECTORS);
    return input instanceof HTMLInputElement ? input.value.trim() : '';
  }

  public detectEmailEditor(composeRoot: HTMLElement): HTMLElement | null {
    if (composeRoot.matches('[contenteditable="true"]')) return composeRoot;
    return queryFirstMatch(composeRoot, OUTLOOK_EDITOR_SELECTORS);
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
    const scope = (composeRoot.closest('div[role="region"], div[data-testid="ComposeContainer"]') as HTMLElement) || composeRoot;
    if (scope.querySelector('[data-mailpulse-control="true"]')) {
      return scope.querySelector<HTMLElement>('[data-mailpulse-control="true"]');
    }

    const editor = this.detectEmailEditor(composeRoot);
    const context: ComposeContext = {
      id: `ol_${Math.random().toString(36).slice(2, 10)}`,
      root: composeRoot,
      isReplyOrForward: Boolean(scope.querySelector('[aria-label*="Reply" i]')),
      trackingEnabled: false,
      trackingPrepared: false,
      trackedEmailId: null,
      lastError: editor ? null : 'Outlook editor unavailable.',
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
    const scope = (composeRoot.closest('div[role="region"], div[data-testid="ComposeContainer"]') as HTMLElement) || composeRoot;
    if (scope.dataset.mailpulseSendBound === 'true') return;
    scope.dataset.mailpulseSendBound = 'true';

    const sendBtn = queryFirstMatch(scope, OUTLOOK_SEND_SELECTORS);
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

    scope.addEventListener(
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
    if (path.includes('sentitems') || path.includes('/sent')) return true;
    const selectedSent = document.querySelector<HTMLElement>(
      'div[role="treeitem"][aria-selected="true"][aria-label*="Sent" i], div[role="treeitem"][aria-selected="true"][title*="Sent" i]',
    );
    if (selectedSent) return true;
    const heading = document.querySelector<HTMLElement>('h1, [role="heading"]');
    return Boolean(heading?.textContent && /^\s*sent items\s*$/i.test(heading.textContent));
  }

  public annotateSentFolderRows(emails: ExtensionTrackedEmailSummary[]): number {
    if (!this.isSentFolderView()) {
      clearSentBadges(document);
      return 0;
    }

    const rows = queryAllMatches(document, [
      'div[role="listbox"] div[role="option"]',
      'div[data-convid]',
      'div[role="row"]',
    ]);
    let annotated = 0;

    for (const row of rows) {
      const subjectEl = queryFirstMatch(row, [
        '[data-testid*="subject" i]',
        '[id*="subject" i]',
        'span.lvHighlightSubjectClass',
        'span[title]',
      ]);
      if (!subjectEl || !subjectEl.parentElement) continue;
      const subjectText = (subjectEl.getAttribute('title') || subjectEl.textContent || '').trim();
      const matched = matchTrackedEmailForRow(emails, subjectText, row.textContent || '', 'outlook');
      if (!matched) continue;

      upsertSentBadgeInRow(row, subjectEl.parentElement, subjectEl, matched);
      annotated += 1;
    }

    return annotated;
  }
}
