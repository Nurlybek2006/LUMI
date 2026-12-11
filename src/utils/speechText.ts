import type { EntryBlock } from '../types/models.ts';
import { parseRichText } from './links.ts';

export const preferredSpeechLocales = { ru: 'ru-RU', en: 'en-US' } as const;
export type SpeechLanguage = keyof typeof preferredSpeechLocales;

export function speechLanguage(code: string): SpeechLanguage | null {
  const tag = code.trim().replace(/_/gu, '-');
  if (!/^(?:ru|en)(?:-[a-z0-9]{1,8})*$/iu.test(tag)) return null;
  return tag.slice(0, 2).toLowerCase() as SpeechLanguage;
}

export function chooseSpeechVoice<T extends { language: string; identifier: string; quality?: string }>(language: SpeechLanguage, voices: readonly T[]): T | undefined {
  const preferred = preferredSpeechLocales[language].toLowerCase();
  const score = (voice: T) => (voice.language.toLowerCase().replace(/_/gu, '-') === preferred ? 2 : 0) + (voice.quality === 'Enhanced' ? 1 : 0);
  return voices.filter((voice) => voice.identifier && speechLanguage(voice.language) === language).sort((a, b) => score(b) - score(a))[0];
}

const htmlEntities: Record<string, string> = { amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"', ndash: '–', mdash: '—', hellip: '…' };

function cleanSpeechText(text: string): string {
  const markup = text
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/giu, (entity, name: string) => {
      if (!name.startsWith('#')) return htmlEntities[name.toLowerCase()] ?? ' ';
      const value = name.slice(1).toLowerCase();
      const code = value.startsWith('x') ? parseInt(value.slice(1), 16) : Number(value);
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : entity;
    })
    .replace(/^[\t ]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[\t ]*\1[\t ]*(?:\r?\n|$)|(?![\s\S]))/gmu, '\n')
    .replace(/<!--[\s\S]*?-->|<(pre|code|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, ' ')
    .replace(/<\/?(?:br|p|h[1-6]|li|div|blockquote|ul|ol)\b[^>]*>/giu, '\n')
    .replace(/<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\s*\/?>/giu, '')
    .replace(/!\[[^\]\n]*\]\([^\s]*(?:\s+"[^"]*")?\)/gu, ' ')
    .replace(/\[([^\]\n]+)\]\((?:(?:[^()\n]|\([^()\n]*\))*)\)/gu, '$1')
    .replace(/^[\t ]*(?:#{1,6}\s+|>\s*|(?:[-+*•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|[☑☐]\s*)/gmu, '');

  // Reuse the notebook renderer's inline markup and URL recognition.
  return parseRichText(markup).map((segment) => segment.url ? ' ' : segment.text).join('')
    .replace(/\b(?:[a-z][a-z\d+.-]*:\/\/|www\.|mailto:)[^\s<>()]+/giu, ' ')
    .replace(/\b[\w.+-]+@[\w.-]+\.\p{L}{2,}\b/gu, ' ')
    .replace(/[*_`~]|(?![\n\r\t])\p{Cc}/gu, '')
    .replace(/[\t\p{Zs}]+/gu, ' ')
    .replace(/ *\r?\n */gu, '\n')
    .replace(/ +([,.!?;:])/gu, '$1')
    .trim();
}

function hasSpeakableText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

export function pronunciationText(value: string): string {
  const text = cleanSpeechText(value).replace(/\s*[\/|]+\s*/gu, ', ');
  return hasSpeakableText(text) ? text : '';
}

const kazakhLetters = /[әғқңөұүһі]/iu;
const sentenceBoundary = /(?<=[.!?…])\s+/u;

function pageText(value: string): string {
  // Legacy pages store plain text, but imported text can contain serialized editor data.
  if (/^\s*(?:\{|\[)/u.test(value)) {
    try {
      const data: unknown = JSON.parse(value);
      if (data && typeof data === 'object') return '';
    } catch { /* A prose line may start with a bracket. */ }
  }
  const text = cleanSpeechText(value);
  return text.split(/\n+/u).map((line) => line.split(sentenceBoundary)
    .filter((sentence) => hasSpeakableText(sentence) && !kazakhLetters.test(sentence)).join(' ')).filter(Boolean).join('\n');
}

type SpeakablePage = { title?: string; content?: string; blocks: readonly EntryBlock[] };

export function extractPageSpeech(page: SpeakablePage, language: SpeechLanguage): string {
  const parts = [pageText(page.title ?? '')];
  for (const block of page.blocks) {
    switch (block.type) {
      case 'paragraph': case 'heading': case 'quote': case 'list': case 'checklist':
        if (!block.languageCode || speechLanguage(block.languageCode) === language) parts.push(pageText(block.text ?? ''));
        break;
      case 'vocabulary_columns':
        for (const column of block.columns ?? []) {
          if (speechLanguage(column.languageCode) === language) {
            for (const cell of column.cells) parts.push(pageText(cell));
          }
        }
        break;
    }
  }
  // `content` mirrors the blocks on modern pages, including code and other skipped text.
  if (!page.blocks.length) parts.push(pageText(page.content ?? ''));
  return parts.filter(Boolean).join('\n\n');
}

/** Keep utterances below the engine's UTF-16 limit, preferring paragraph and sentence breaks. */
export function chunkSpeech(text: string, maxLength: number): string[] {
  if (!Number.isSafeInteger(maxLength) || maxLength < 2) throw new RangeError('Invalid speech input limit');
  const chunks: string[] = [];
  let graphemes: Intl.Segmenter | undefined;
  let remaining = text.trim();
  while (remaining.length > maxLength) {
    const window = remaining.slice(0, maxLength + 1);
    const paragraph = window.lastIndexOf('\n\n', maxLength - 1);
    const sentence = Array.from(window.matchAll(/[.!?…][”’"»)]*(?=\s)/gu)).at(-1);
    const sentenceEnd = sentence ? sentence.index + sentence[0].length : 0;
    const wordEnd = Array.from(window.matchAll(/\s+/gu)).at(-1)?.index ?? 0;
    let end = [paragraph, sentenceEnd].find((index) => index >= maxLength / 2 && index <= maxLength) ?? wordEnd;
    if (end <= 0) {
      // An overlong token has no word boundary. Prefer a grapheme break, then a code point.
      end = maxLength;
      if (typeof Intl.Segmenter === 'function') {
        graphemes ??= new Intl.Segmenter();
        end = graphemes.segment(remaining).containing(end)?.index || end;
      }
      if (/^[\uDC00-\uDFFF]/u.test(remaining.slice(end))) end -= 1;
    }
    chunks.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}
