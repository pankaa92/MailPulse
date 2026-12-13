import type { EmailProvider } from '../types/mailpulse.ts';

export interface ComposeContext {
  id: string;
  root: HTMLElement;
  isReplyOrForward: boolean;
  trackingEnabled: boolean;
  trackingPrepared: boolean;
  trackedEmailId: string | null;
  lastError: string | null;
}

export interface EmailPlatformAdapter {
  readonly provider: EmailProvider;
  detectComposeWindow(): HTMLElement[];
  detectRecipientFields(composeRoot: HTMLElement): string[];
  detectSubjectField(composeRoot: HTMLElement): string;
  detectEmailEditor(composeRoot: HTMLElement): HTMLElement | null;
  insertTrackingPixel(composeRoot: HTMLElement, pixelUrl: string): boolean;
  removeTrackingPixel(composeRoot: HTMLElement): void;
  rewriteTrackedLinks(
    composeRoot: HTMLElement,
    linkMappings: Array<{ originalUrl: string; clickUrl: string }>,
  ): number;
  restoreTrackedLinks(composeRoot: HTMLElement): void;
  addTrackingControls(
    composeRoot: HTMLElement,
    onToggle: (enabled: boolean, context: ComposeContext) => void,
  ): HTMLElement | null;
  detectSendAction(
    composeRoot: HTMLElement,
    onBeforeSend: (context: ComposeContext) => Promise<void>,
  ): void;
  observeComposeChanges(onComposeFound: (composeRoot: HTMLElement) => void): () => void;
  handleNavigation(onNavigate: () => void): () => void;
}

export function queryFirstMatch(root: ParentNode, selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const match = root.querySelector<HTMLElement>(selector);
    if (match) return match;
  }
  return null;
}

export function queryAllMatches(root: ParentNode, selectors: string[]): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  for (const selector of selectors) {
    root.querySelectorAll<HTMLElement>(selector).forEach((el) => seen.add(el));
  }
  return Array.from(seen);
}

export function extractEmailsFromText(text: string): string[] {
  const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  return Array.from(new Set(matches.map((m) => m.toLowerCase())));
}

export function injectPixelIntoEditor(editor: HTMLElement, pixelUrl: string): boolean {
  if (!editor || !editor.isConnected) return false;
  const existing = editor.querySelector<HTMLImageElement>('img[data-mailpulse-pixel="true"]');
  if (existing) {
    existing.src = pixelUrl;
    return true;
  }

  const img = editor.ownerDocument.createElement('img');
  img.src = pixelUrl;
  img.width = 1;
  img.height = 1;
  img.alt = '';
  img.setAttribute('data-mailpulse-pixel', 'true');
  img.setAttribute('aria-hidden', 'true');
  img.style.width = '1px';
  img.style.height = '1px';
  img.style.opacity = '0.01';
  img.style.border = '0';
  img.style.pointerEvents = 'none';
  editor.appendChild(img);

  return Boolean(editor.querySelector('img[data-mailpulse-pixel="true"]'));
}

export function removePixelFromEditor(editor: HTMLElement | null): void {
  if (!editor) return;
  editor.querySelectorAll('img[data-mailpulse-pixel="true"]').forEach((el) => el.remove());
}

export function rewriteEditorLinks(
  editor: HTMLElement,
  linkMappings: Array<{ originalUrl: string; clickUrl: string }>,
): number {
  if (!editor || linkMappings.length === 0) return 0;
  const mapping = new Map(linkMappings.map((item) => [item.originalUrl, item.clickUrl]));
  let rewritten = 0;

  editor.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((anchor) => {
    const currentHref = anchor.getAttribute('href') || '';
    const trackedHref = mapping.get(currentHref);
    if (trackedHref) {
      anchor.setAttribute('data-mailpulse-original-url', currentHref);
      anchor.setAttribute('href', trackedHref);
      rewritten += 1;
    }
  });

  return rewritten;
}

export function restoreEditorLinks(editor: HTMLElement | null): void {
  if (!editor) return;
  editor.querySelectorAll<HTMLAnchorElement>('a[data-mailpulse-original-url]').forEach((anchor) => {
    const original = anchor.getAttribute('data-mailpulse-original-url');
    if (original) {
      anchor.setAttribute('href', original);
    }
    anchor.removeAttribute('data-mailpulse-original-url');
  });
}
