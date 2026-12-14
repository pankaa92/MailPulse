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

const COMPOSE_SELECTORS = [
  'div[role="dialog"]',
  'form[enctype="multipart/form-data"]',
  'div.M9',
  'div.AD',
];

const EDITOR_SELECTORS = [
  'div[aria-label="Message Body"][contenteditable="true"]',
  'div[role="textbox"][aria-multiline="true"][contenteditable="true"]',
  'div.Am.Al.editable[contenteditable="true"]',
  'div[g_editable="true"][contenteditable="true"]',
];

const RECIPIENT_SELECTORS = [
  'input[peoplekit-id]',
  'div[data-hovercard-id]',
  'span[email]',
  'textarea[name="to"]',
  'input[aria-label*="To" i]',
  'input[aria-label*="Recipients" i]',
  'div[name="to"] span',
];

const SUBJECT_SELECTORS = [
  'input[name="subjectbox"]',
  'input[aria-label="Subject"]',
  'input[placeholder*="Subject" i]',
];

const SEND_BUTTON_SELECTORS = [
  'div[role="button"][data-tooltip*="Send" i]',
  'div[role="button"][aria-label*="Send" i]',
  'button[aria-label*="Send" i]',
];

const TOOLBAR_SELECTORS = [
  'tr.btC',
  'div[role="toolbar"]',
  'td.gU.Up',
];

export class GmailAdapter implements EmailPlatformAdapter {
  public readonly provider = 'gmail' as const;
  private contexts = new WeakMap<HTMLElement, ComposeContext>();

  public detectComposeWindow(): HTMLElement[] {
    return queryAllMatches(document, COMPOSE_SELECTORS).filter((el) =>
      Boolean(this.detectEmailEditor(el)),
    );
  }

  public detectRecipientFields(composeRoot: HTMLElement): string[] {
    const collected = new Set<string>();
    const fields = queryAllMatches(composeRoot, RECIPIENT_SELECTORS);

    for (const el of fields) {
      const emailAttr = el.getAttribute('email') || el.getAttribute('data-hovercard-id') || '';
      if (emailAttr) {
        extractEmailsFromText(emailAttr).forEach((e) => collected.add(e));
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        extractEmailsFromText(el.value).forEach((e) => collected.add(e));
      } else if (el.textContent) {
        extractEmailsFromText(el.textContent).forEach((e) => collected.add(e));
      }
    }

    return Array.from(collected);
  }

  public detectSubjectField(composeRoot: HTMLElement): string {
    const input = queryFirstMatch(composeRoot, SUBJECT_SELECTORS);
    if (input instanceof HTMLInputElement) {
      return input.value.trim();
    }
    const threadHeading = document.querySelector<HTMLElement>('h2.hP, div[role="main"] h2');
    return threadHeading?.textContent?.trim() || '';
  }

  public detectEmailEditor(composeRoot: HTMLElement): HTMLElement | null {
    return queryFirstMatch(composeRoot, EDITOR_SELECTORS);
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
    const toolbar = queryFirstMatch(composeRoot, TOOLBAR_SELECTORS);
    const isReplyOrForward = !composeRoot.matches('div[role="dialog"]');

    const context: ComposeContext = {
      id: `gm_${Math.random().toString(36).slice(2, 10)}`,
      root: composeRoot,
      isReplyOrForward,
      trackingEnabled: false,
      trackingPrepared: false,
      trackedEmailId: null,
      lastError: editor ? null : 'Message editor could not be verified.',
    };
    this.contexts.set(composeRoot, context);

    const container = document.createElement('div');
    container.setAttribute('data-mailpulse-control', 'true');
    container.style.cssText =
      'display:inline-flex;align-items:center;gap:8px;padding:4px 10px;margin:0 6px;border-radius:8px;background:#0F172A;border:1px solid #1E293B;color:#E2E8F0;font-family:system-ui,sans-serif;font-size:12px;';

    const statusDot = document.createElement('span');
    statusDot.style.cssText =
      'width:7px;height:7px;border-radius:9999px;background:#64748B;display:inline-block;';

    const label = document.createElement('span');
    label.textContent = editor ? 'MailPulse: Track Email' : 'MailPulse: Unavailable';
    label.style.fontWeight = '600';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.textContent = 'Off';
    toggleBtn.disabled = !editor;
    toggleBtn.style.cssText =
      'padding:2px 8px;border-radius:6px;border:1px solid #334155;background:#1E293B;color:#CBD5E1;cursor:pointer;font-size:11px;font-weight:600;';

    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.detectEmailEditor(composeRoot)) {
        context.trackingEnabled = false;
        context.lastError = 'Editor unavailable; tracking not enabled.';
        label.textContent = 'MailPulse: Unavailable';
        return;
      }
      context.trackingEnabled = !context.trackingEnabled;
      statusDot.style.background = context.trackingEnabled ? '#16A34A' : '#64748B';
      toggleBtn.textContent = context.trackingEnabled ? 'On' : 'Off';
      toggleBtn.style.background = context.trackingEnabled ? '#14532D' : '#1E293B';
      toggleBtn.style.borderColor = context.trackingEnabled ? '#16A34A' : '#334155';
      toggleBtn.style.color = context.trackingEnabled ? '#DCFCE7' : '#CBD5E1';
      label.textContent = context.trackingEnabled
        ? 'MailPulse: Tracking On'
        : 'MailPulse: Track Email';
      onToggle(context.trackingEnabled, context);
    });

    container.append(statusDot, label, toggleBtn);

    if (toolbar) {
      toolbar.appendChild(container);
    } else if (editor && editor.parentElement) {
      editor.parentElement.insertBefore(container, editor);
    } else {
      return null;
    }

    return container;
  }

  public detectSendAction(
    composeRoot: HTMLElement,
    onBeforeSend: (context: ComposeContext) => Promise<void>,
  ): void {
    if (composeRoot.dataset.mailpulseSendBound === 'true') return;
    composeRoot.dataset.mailpulseSendBound = 'true';

    const handleSendTrigger = async () => {
      const ctx = this.contexts.get(composeRoot);
      if (!ctx || !ctx.trackingEnabled) return;
      await onBeforeSend(ctx);
    };

    const sendButtons = queryAllMatches(composeRoot, SEND_BUTTON_SELECTORS);
    for (const btn of sendButtons) {
      btn.addEventListener(
        'mousedown',
        () => {
          void handleSendTrigger();
        },
        { capture: true },
      );
    }

    composeRoot.addEventListener(
      'keydown',
      (evt: KeyboardEvent) => {
        if ((evt.ctrlKey || evt.metaKey) && evt.key === 'Enter') {
          void handleSendTrigger();
        }
      },
      { capture: true },
    );
  }

  public observeComposeChanges(onComposeFound: (composeRoot: HTMLElement) => void): () => void {
    const scan = () => {
      for (const win of this.detectComposeWindow()) {
        onComposeFound(win);
      }
    };
    scan();

    const observer = new MutationObserver(() => {
      scan();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }

  public handleNavigation(onNavigate: () => void): () => void {
    const listener = () => onNavigate();
    window.addEventListener('hashchange', listener);
    window.addEventListener('popstate', listener);
    return () => {
      window.removeEventListener('hashchange', listener);
      window.removeEventListener('popstate', listener);
    };
  }

  public isSentFolderView(): boolean {
    const hash = window.location.hash.toLowerCase();
    if (hash.includes('#sent') || hash.includes('in%3asent') || hash.includes('in:sent')) {
      return true;
    }
    const activeNav = document.querySelector<HTMLElement>(
      'div[role="navigation"] .nZ a[href*="#sent"], div[role="navigation"] [aria-current="page"][data-tooltip="Sent"], div[role="navigation"] .ain a[href*="#sent"]',
    );
    return Boolean(activeNav);
  }

  public annotateSentFolderRows(emails: ExtensionTrackedEmailSummary[]): number {
    if (!this.isSentFolderView()) {
      clearSentBadges(document);
      return 0;
    }

    const rows = document.querySelectorAll<HTMLElement>('div[role="main"] tr.zA');
    let annotated = 0;

    rows.forEach((row) => {
      const subjectEl = row.querySelector<HTMLElement>('span.bog, span.bqe');
      if (!subjectEl) return;
      const subjectText = subjectEl.textContent?.trim() || '';
      const matched = matchTrackedEmailForRow(emails, subjectText, row.textContent || '', 'gmail');
      if (!matched) return;

      const anchorParent = (subjectEl.closest('.y6') as HTMLElement) || subjectEl.parentElement;
      if (!anchorParent) return;
      const beforeEl = anchorParent === subjectEl.parentElement ? subjectEl : subjectEl.closest('.y6 > *') || anchorParent.firstChild;
      upsertSentBadgeInRow(row, anchorParent, beforeEl, matched);
      annotated += 1;
    });

    return annotated;
  }
}
