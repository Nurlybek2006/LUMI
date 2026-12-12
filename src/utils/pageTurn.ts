export function shouldCommitPageTurn(translationX: number, velocityX: number, width: number): boolean {
  return Math.abs(translationX) >= Math.max(64, width * 0.18) || Math.abs(velocityX) > 850;
}

export function nextPageIndex(index: number, direction: -1 | 1, pageCount: number): number {
  return clampPageIndex(index + direction, pageCount);
}

export function clampPageIndex(index: number, pageCount: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(pageCount) || pageCount <= 0) return 0;
  return Math.max(0, Math.min(Math.max(0, Math.floor(pageCount) - 1), Math.floor(index)));
}

export function parsePageIndex(input: string, pageCount: number): number | null {
  const digits = input.trim().replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\uFF10-\uFF19]/gu, digit => {
    const code = digit.charCodeAt(0);
    const zero = code >= 0xFF10 ? 0xFF10 : code >= 0x0966 ? 0x0966 : code >= 0x06F0 ? 0x06F0 : 0x0660;
    return String(code - zero);
  });
  if (!/^[0-9]+$/u.test(digits)) return null;
  const number = Number(digits);
  return Number.isSafeInteger(number) && number >= 1 && number <= pageCount ? number - 1 : null;
}

export function resolvePageIndex(saved: string | null, pages: readonly { entryId: string; segment: number; date: string }[], requestedDate?: string): number {
  let candidate = 0;
  if (saved) {
    try {
      const value: unknown = JSON.parse(saved);
      if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0) candidate = value;
      else if (value && typeof value === 'object' && 'entryId' in value && typeof value.entryId === 'string' && 'segment' in value && Number.isInteger(value.segment)) {
        const match = pages.findIndex((page) => page.entryId === value.entryId && page.segment === value.segment);
        if (match >= 0) candidate = match;
      }
    } catch { /* Invalid or obsolete bookmarks start at the first valid page. */ }
  }
  if (requestedDate) {
    const requestedIndex = pages.findIndex((page) => page.date === requestedDate);
    if (requestedIndex >= 0) candidate = requestedIndex;
  }
  return clampPageIndex(candidate, pages.length);
}

export type PageAnimation = 'realistic' | 'smooth' | 'slide' | 'none';
export type TurnDirection = -1 | 1;

export function effectivePageAnimation(setting: string | null, reduceMotion: boolean): PageAnimation {
  if (reduceMotion || setting === 'none') return 'none';
  return setting === 'realistic' || setting === 'slide' ? setting : 'smooth';
}

export function swipeDirection(dx: number, dy: number, vx: number, width: number): TurnDirection | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || width <= 0) return null;
  if (Math.abs(dx) < Math.max(22, 1.6 * Math.abs(dy))) return null;
  if (!shouldCommitPageTurn(dx, dx * vx > 0 ? vx : 0, width)) return null;
  return dx < 0 ? 1 : -1;
}

// An obsolete animation completion must never release or commit a later turn.
export class PageTurnGate {
  private generation = 0;
  private busy = false;
  begin(index: number, direction: TurnDirection, count: number) {
    const target = nextPageIndex(index, direction, count);
    if (this.busy || target === index || count < 2) return null;
    this.busy = true;
    return { ticket: ++this.generation, target };
  }
  owns(ticket: number) { return this.busy && ticket === this.generation; }
  cancel() { this.busy = false; this.generation++; }
}

export function resolveNotebookPageIndex(saved: string | null, pages: readonly { id: string }[], requestedId?: string) {
  const requested = pages.findIndex(page => page.id === requestedId);
  if (requested >= 0) return requested;
  try {
    const value: unknown = JSON.parse(saved ?? '0');
    if (typeof value === 'number') return clampPageIndex(value, pages.length);
    if (value && typeof value === 'object' && 'pageId' in value) {
      const index = pages.findIndex(page => page.id === value.pageId);
      if (index >= 0) return index;
      if ('index' in value && typeof value.index === 'number') return clampPageIndex(value.index, pages.length);
    }
  } catch { /* A legacy or damaged bookmark can be ignored. */ }
  return 0;
}
