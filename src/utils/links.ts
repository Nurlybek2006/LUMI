// Automatic web-link detection for notebook text.
// Notebook blocks store plain text with lightweight `**bold**` and `_italic_` markers,
// so links are detected at render time and never written back into user content.

export type RichSegment = { text: string; bold?: boolean; italic?: boolean; url?: string };
export type UrlMatch = { start: number; end: number; text: string; url: string };

const MAX_URL_LENGTH = 2048;
// Candidate: scheme or www. prefix followed by non-space characters that are not obvious delimiters.
const CANDIDATE = /(?:https?:\/\/|www\.)[^\s<>"'`«»“”‘’、。，]+/giu;
// A link may not start in the middle of a word, an email address or a path.
const BLOCKED_PREFIX = /[\p{L}\p{N}_@./\\-]/u;
const TRAILING = /[.,;:!?*'"…»”’]/u;
const HOST = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,62}[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,62}[\p{L}\p{N}])?)*$/u;
const CONTROL = /[\u0000-\u001F\u007F\s]/u;

function trimTrailing(raw: string): string {
  let value = raw;
  for (;;) {
    const last = value[value.length - 1];
    if (!last) return value;
    if (TRAILING.test(last)) { value = value.slice(0, -1); continue; }
    const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
    const open = pairs[last];
    if (open) {
      const opened = value.split(open).length - 1;
      const closed = value.split(last).length - 1;
      if (closed > opened) { value = value.slice(0, -1); continue; }
    }
    return value;
  }
}

/** Returns a safe http(s) URL for a detected link or `null` for anything else. */
export function safeWebUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > MAX_URL_LENGTH || CONTROL.test(text)) return null;
  const withScheme = /^www\./iu.test(text) ? `https://${text}` : text;
  const match = /^(https?):\/\/([^/?#]+)(.*)$/iu.exec(withScheme);
  if (!match) return null; // rejects javascript:, data:, file:, intent:, mailto: and every other scheme
  const authority = match[2]!;
  if (authority.includes('@')) return null; // credentials in links are a common phishing trick
  const host = authority.replace(/:\d{1,5}$/u, '');
  if (!HOST.test(host) && !/^\[[0-9a-f:.]+\]$/iu.test(host)) return null;
  if (/^www\./iu.test(text) && !host.includes('.', 4)) return null;
  if (!host.includes('.') && host.toLowerCase() !== 'localhost' && !host.startsWith('[')) return null;
  return `${match[1]!.toLowerCase()}://${authority}${match[3] ?? ''}`;
}

/** Finds web links in plain text. Emails, bare numbers and other schemes are ignored. */
export function findUrls(text: string): UrlMatch[] {
  const result: UrlMatch[] = [];
  if (!text || (!text.includes('http') && !text.includes('www.') && !text.includes('HTTP') && !text.includes('WWW.'))) return result;
  CANDIDATE.lastIndex = 0;
  for (let found = CANDIDATE.exec(text); found; found = CANDIDATE.exec(text)) {
    const start = found.index;
    const before = start > 0 ? text[start - 1]! : '';
    if (before && BLOCKED_PREFIX.test(before)) continue;
    const value = trimTrailing(found[0]);
    const url = safeWebUrl(value);
    if (!url) continue;
    result.push({ start, end: start + value.length, text: value, url });
  }
  return result;
}

function linkify(text: string, style: Omit<RichSegment, 'text'>, out: RichSegment[]) {
  let cursor = 0;
  for (const match of findUrls(text)) {
    if (match.start > cursor) out.push({ ...style, text: text.slice(cursor, match.start) });
    out.push({ ...style, text: match.text, url: match.url });
    cursor = match.end;
  }
  if (cursor < text.length) out.push({ ...style, text: text.slice(cursor) });
}

/**
 * Splits stored notebook text into renderable segments.
 * Links are located first and masked, so underscores or asterisks inside a URL
 * never become italic/bold markers and the destination stays intact.
 */
export function parseRichText(content: string): RichSegment[] {
  const links = findUrls(content);
  let masked = content;
  for (const link of links) masked = masked.slice(0, link.start) + 'x'.repeat(link.end - link.start) + masked.slice(link.end);
  const out: RichSegment[] = [];
  const marker = /\*\*[^*]+\*\*|_[^_]+_/gu;
  let cursor = 0;
  for (let found = marker.exec(masked); found; found = marker.exec(masked)) {
    if (found.index > cursor) linkify(content.slice(cursor, found.index), {}, out);
    const bold = found[0].startsWith('**');
    const inner = content.slice(found.index + (bold ? 2 : 1), found.index + found[0].length - (bold ? 2 : 1));
    linkify(inner, bold ? { bold: true } : { italic: true }, out);
    cursor = found.index + found[0].length;
  }
  if (cursor < content.length) linkify(content.slice(cursor), {}, out);
  return out;
}
