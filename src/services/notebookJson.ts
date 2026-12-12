import { toByteArray } from 'base64-js';
import type { EntryBlock, NotebookPage, NotebookType, ThemeId } from '../types/models.ts';
import { isLocalDateKey } from '../utils/calendar.ts';
import { parseTime } from '../utils/taskTime.ts';
import { resolveNotebookCover, type NotebookCover } from '../utils/notebookCover.ts';

export const MAX_NOTEBOOK_BYTES = 16 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGES_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 24_000_000;
const MAX_PAGES = 1000;
const MAX_BLOCKS = 20_000;
const MAX_ITEMS = 10_000;

type ErrorReason = 'invalid' | 'version' | 'size' | 'image';

export class NotebookJsonError extends Error {
  readonly reason: ErrorReason;
  readonly field: string;

  constructor(reason: ErrorReason, field = '') {
    super(field ? reason + ': ' + field : reason);
    this.reason = reason;
    this.field = field;
  }
}

export type PortableBlock = Omit<EntryBlock, 'id' | 'uri'> & { imageId?: string };
export type PortablePage = { title: string; content?: string; blocks: PortableBlock[]; createdAt?: string; updatedAt?: string };
export type PortableEntry = PortablePage & { date: string; mood: string | null; tags: string[] };
export type PortableTask = { title: string; date: string; dueTime: string | null; completed: boolean; priority: number; createdAt?: string };
export type Translation = { languageCode: string; value: string };
export type PortableWord = {
  translations: Translation[]; example: string; exampleTranslation: string; notes: string; tags: string[];
  favorite: boolean; learned: boolean; repetitions: number; nextReview: string; createdAt?: string;
};
export const imageExtensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as const;
export type ImageMime = keyof typeof imageExtensions;
export type PortableImage = { id: string; mimeType: ImageMime; base64: string };
export type NotebookJson = {
  format: 'lumi-notebook'; version: 1 | 2; exportedAt: string;
  notebook: {
    title: string; type: NotebookType; themeId: ThemeId; icon: string; cover?: NotebookCover;
    pages: PortablePage[]; journalEntries: PortableEntry[]; tasks: PortableTask[];
    vocabulary: { languages: string[]; words: PortableWord[] };
  };
  images: PortableImage[];
};

const notebookTypes = new Set<NotebookType>(['general', 'journal', 'vocabulary', 'planner']);
const themeIds = new Set<ThemeId>(['classic', 'halloween', 'winter', 'creative', 'midnight', 'warm']);
const blockTypes = new Set<EntryBlock['type']>(['paragraph', 'heading', 'quote', 'list', 'checklist', 'code', 'image', 'vocabulary_columns']);

function invalid(field: string): never { throw new NotebookJsonError('invalid', field); }

function record(value: unknown, keys: readonly string[], field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) invalid(field);
  if (Object.keys(value).some(key => !keys.includes(key))) invalid(field);
  return value as Record<string, unknown>;
}

function array(value: unknown, max: number, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(field);
  if (value.length > max) throw new NotebookJsonError('size', field);
  return value;
}

function string(value: unknown, max: number, field: string): string {
  if (typeof value !== 'string' || value.includes('\0')) invalid(field);
  if (value.length > max) throw new NotebookJsonError('size', field);
  return value;
}

function boolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') invalid(field);
  return value;
}

function date(value: unknown, field: string): string {
  if (!isLocalDateKey(value)) invalid(field);
  return value;
}

function timestamp(value: unknown, field: string): string {
  const s = string(value, 24, field);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString() !== s) invalid(field);
  return s;
}

function identity(value: unknown, field: string): string {
  const s = string(value, 128, field);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_:-]*$/u.test(s)) invalid(field);
  return s;
}

function optionalId(value: unknown, field: string): void {
  if (value !== undefined) identity(value, field);
}

function languageCode(value: unknown, field: string): string {
  const code = string(value, 35, field);
  if (!code.trim() || Object.hasOwn(Object.prototype, code) || code === 'prototype') invalid(field);
  return code;
}

function integer(value: unknown, min: number, max: number, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) invalid(field);
  return value;
}

export function imageMime(bytes: Uint8Array): ImageMime | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  const withinLimit = (w: number, h: number) => w > 0 && h > 0 && w * h <= MAX_IMAGE_PIXELS;
  if (bytes.length >= 33 && ascii(0, 8) === '\x89PNG\r\n\x1a\n' && ascii(12, 4) === 'IHDR') {
    if (withinLimit(view.getUint32(16), view.getUint32(20))) return 'image/png';
  } else if (bytes.length >= 14 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) {
    if (withinLimit(view.getUint16(6, true), view.getUint16(8, true))) return 'image/gif';
  } else if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const chunk = ascii(12, 4);
    const uint24 = (i: number) => view.getUint16(i, true) + view.getUint8(i + 2) * 65536;
    if (chunk === 'VP8X' && withinLimit(uint24(24) + 1, uint24(27) + 1)) return 'image/webp';
    if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const dimensions = view.getUint32(21, true);
      if (withinLimit((dimensions & 16383) + 1, ((dimensions >> 14) & 16383) + 1)) return 'image/webp';
    }
    if (chunk === 'VP8 ' && ascii(23, 3) === '\x9d\x01\x2a'
      && withinLimit(view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383)) return 'image/webp';
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < bytes.length && bytes[offset++] === 0xff) {
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++]!;
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8
        && withinLimit(view.getUint16(offset + 5), view.getUint16(offset + 3))) return 'image/jpeg';
      offset += length;
    }
  }
  return undefined;
}

function asset(value: unknown, field: string): PortableImage {
  const image = record(value, ['id', 'mimeType', 'base64'], field);
  const id = identity(image.id, field + '.id');
  const base64 = string(image.base64, Math.ceil(MAX_IMAGE_BYTES / 3) * 4, field + '.base64');
  if (!base64.length || base64.length % 4 || /[^a-zA-Z0-9+/]/u.test(base64.replace(/={1,2}$/u, ''))) throw new NotebookJsonError('image', field);
  const bytes = toByteArray(base64);
  if (bytes.length > MAX_IMAGE_BYTES) throw new NotebookJsonError('size', field);
  const mimeType = imageMime(bytes);
  if (!mimeType || mimeType !== image.mimeType) throw new NotebookJsonError('image', field);
  return { id, mimeType, base64 };
}

function block(value: unknown, field: string): PortableBlock {
  const source = record(value, ['id', 'type', 'text', 'imageId', 'checked', 'level', 'ordered', 'languageCode', 'columns'], field);
  const type = source.type as EntryBlock['type'];
  if (!blockTypes.has(type)) invalid(field + '.type');
  optionalId(source.id, field + '.id');
  const result: PortableBlock = { type };
  if (source.text !== undefined) result.text = string(source.text, 256_000, field + '.text');
  if (source.languageCode !== undefined) result.languageCode = languageCode(source.languageCode, field + '.languageCode');
  if (source.level !== undefined) {
    if (type !== 'heading') invalid(field + '.level');
    result.level = integer(source.level, 1, 3, field + '.level') as 1 | 2 | 3;
  }
  if (source.checked !== undefined) {
    if (type !== 'checklist') invalid(field + '.checked');
    result.checked = boolean(source.checked, field + '.checked');
  }
  if (source.ordered !== undefined) {
    if (type !== 'list') invalid(field + '.ordered');
    result.ordered = boolean(source.ordered, field + '.ordered');
  }
  if (type === 'image') result.imageId = identity(source.imageId, field + '.imageId');
  else if (source.imageId !== undefined) invalid(field + '.imageId');
  if (type === 'vocabulary_columns') {
    result.columns = array(source.columns, 32, field + '.columns').map((item, i) => {
      const key = field + '.columns[' + i + ']';
      const column = record(item, ['languageCode', 'title', 'cells'], key);
      return { languageCode: string(column.languageCode, 35, key + '.languageCode'), title: string(column.title, 256, key + '.title'),
        cells: array(column.cells, 1000, key + '.cells').map(cell => string(cell, 20_000, key + '.cells')) };
    });
  } else if (source.columns !== undefined) invalid(field + '.columns');
  return result;
}

export function validateNotebookJson(value: unknown): NotebookJson {
  const root = record(value, ['format', 'version', 'exportedAt', 'notebook', 'images'], 'root');
  if (root.format !== 'lumi-notebook') invalid('format');
  if (root.version !== 1 && root.version !== 2) throw new NotebookJsonError('version');
  const exportedAt = timestamp(root.exportedAt, 'exportedAt');
  const n = record(root.notebook, ['id', 'title', 'type', 'icon', 'themeId', 'cover', 'pages', 'journalEntries', 'tasks', 'vocabulary'], 'notebook');
  optionalId(n.id, 'notebook.id');
  const title = string(n.title, MAX_NOTEBOOK_BYTES, 'notebook.title');
  if (!title.trim()) invalid('notebook.title');
  const type = n.type as NotebookType;
  const themeId = n.themeId as ThemeId;
  if (!notebookTypes.has(type)) invalid('notebook.type');
  if (!themeIds.has(themeId)) invalid('notebook.themeId');
  const icon = n.icon === undefined ? 'book-open' : identity(n.icon, 'notebook.icon');
  if (Object.hasOwn(Object.prototype, icon)) invalid('notebook.icon');
  const rawCover = n.cover && typeof n.cover === 'object' && !Array.isArray(n.cover) ? n.cover as Record<string, unknown> : {};
  const cover = resolveNotebookCover(themeId, rawCover.color, rawCover.icon);

  let blockCount = 0;
  const usedImages = new Set<string>();
  function page(source: Record<string, unknown>, field: string): PortablePage {
    optionalId(source.id, field + '.id');
    const items = array(source.blocks, MAX_BLOCKS, field + '.blocks');
    blockCount += items.length;
    if (blockCount > MAX_BLOCKS) throw new NotebookJsonError('size', field + '.blocks');
    const blocks = items.map((item, i) => block(item, field + '.blocks[' + i + ']'));
    for (const item of blocks) if (item.imageId) usedImages.add(item.imageId);
    return { title: string(source.title ?? '', 512, field + '.title'), blocks,
      ...(source.content === undefined ? {} : { content: string(source.content, 1_000_000, field + '.content') }),
      ...(source.createdAt === undefined ? {} : { createdAt: timestamp(source.createdAt, field + '.createdAt') }),
      ...(source.updatedAt === undefined ? {} : { updatedAt: timestamp(source.updatedAt, field + '.updatedAt') }) };
  }
  const pageKeys = ['id', 'title', 'content', 'blocks', 'createdAt', 'updatedAt'];
  const pages = array(n.pages, MAX_PAGES, 'notebook.pages').map((item, i) => {
    const key = 'notebook.pages[' + i + ']';
    return page(record(item, pageKeys, key), key);
  });
  const entryDates = new Set<string>();
  const tags = (value: unknown, field: string) => array(value, 100, field).map(item => string(item, 512, field));
  const journalEntries = array(n.journalEntries ?? [], MAX_PAGES - pages.length, 'notebook.journalEntries').map((item, i) => {
    const key = 'notebook.journalEntries[' + i + ']';
    const entry = record(item, [...pageKeys, 'date', 'mood', 'tags'], key);
    const entryDate = date(entry.date, key + '.date');
    if (entryDates.has(entryDate)) invalid(key + '.date');
    entryDates.add(entryDate);
    return { ...page(entry, key), date: entryDate, mood: entry.mood == null ? null : string(entry.mood, 80, key + '.mood'), tags: tags(entry.tags ?? [], key + '.tags') };
  });
  const tasks = array(n.tasks ?? [], MAX_ITEMS, 'notebook.tasks').map((item, i): PortableTask => {
    const key = 'notebook.tasks[' + i + ']';
    const task = record(item, ['id', 'title', 'date', 'dueTime', 'completed', 'priority', 'createdAt'], key);
    optionalId(task.id, key + '.id');
    const dueTime = task.dueTime ?? null;
    if (dueTime !== null && (typeof dueTime !== 'string' || !parseTime(dueTime))) invalid(key + '.dueTime');
    return { title: string(task.title, 20_000, key + '.title'), date: date(task.date, key + '.date'), dueTime,
      completed: boolean(task.completed ?? false, key + '.completed'), priority: integer(task.priority ?? 0, 0, 9, key + '.priority'),
      ...(task.createdAt === undefined ? {} : { createdAt: timestamp(task.createdAt, key + '.createdAt') }) };
  });
  const v = record(n.vocabulary ?? {}, ['languages', 'words'], 'notebook.vocabulary');
  const languages = array(v.languages ?? [], 64, 'notebook.vocabulary.languages').map(item => languageCode(item, 'notebook.vocabulary.languages'));
  if (new Set(languages).size !== languages.length) invalid('notebook.vocabulary.languages');
  const words = array(v.words ?? [], MAX_ITEMS, 'notebook.vocabulary.words').map((item, i): PortableWord => {
    const key = 'notebook.vocabulary.words[' + i + ']';
    const word = record(item, ['id', 'translations', 'example', 'exampleTranslation', 'notes', 'tags', 'favorite', 'learned', 'repetitions', 'nextReview', 'createdAt'], key);
    optionalId(word.id, key + '.id');
    const translations = array(word.translations, 64, key + '.translations').map(item => {
      const translation = record(item, ['id', 'languageCode', 'value'], key + '.translations');
      optionalId(translation.id, key + '.translations.id');
      return { languageCode: languageCode(translation.languageCode, key + '.translations.languageCode'), value: string(translation.value, 20_000, key + '.translations.value') };
    });
    if (translations.length < 2 || new Set(translations.map(item => item.languageCode)).size !== translations.length) invalid(key + '.translations');
    return { translations, example: string(word.example ?? '', 20_000, key + '.example'),
      exampleTranslation: string(word.exampleTranslation ?? '', 20_000, key + '.exampleTranslation'),
      notes: string(word.notes ?? '', 20_000, key + '.notes'), tags: tags(word.tags ?? [], key + '.tags'),
      favorite: boolean(word.favorite ?? false, key + '.favorite'), learned: boolean(word.learned ?? false, key + '.learned'),
      repetitions: integer(word.repetitions ?? 0, 0, 1_000_000, key + '.repetitions'), nextReview: date(word.nextReview ?? exportedAt.slice(0, 10), key + '.nextReview'),
      ...(word.createdAt === undefined ? {} : { createdAt: timestamp(word.createdAt, key + '.createdAt') }) };
  });
  const imageIds = new Set<string>();
  let imageBytes = 0;
  const images = array(root.images ?? [], 100, 'images').map((item, i) => {
    const image = asset(item, 'images[' + i + ']');
    if (imageIds.has(image.id) || !usedImages.has(image.id)) invalid('images[' + i + '].id');
    imageIds.add(image.id);
    imageBytes += image.base64.length * 3 / 4 - (image.base64.endsWith('==') ? 2 : image.base64.endsWith('=') ? 1 : 0);
    if (imageBytes > MAX_IMAGES_BYTES) throw new NotebookJsonError('size', 'images');
    return image;
  });
  if (imageIds.size !== usedImages.size) throw new NotebookJsonError('image', 'images');
  return { format: 'lumi-notebook', version: root.version, exportedAt, notebook: { title, type, themeId, icon, ...(root.version === 2 || n.cover !== undefined ? { cover } : {}), pages, journalEntries, tasks, vocabulary: { languages, words } }, images };
}

export function parseNotebookJson(text: string): NotebookJson {
  if (text.length > MAX_NOTEBOOK_BYTES) throw new NotebookJsonError('size');
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\uFEFF/u, '')); }
  catch { throw new NotebookJsonError('invalid'); }
  return validateNotebookJson(value);
}

export function notebookPlainText(page: PortablePage, separator: string): string {
  return page.blocks.map(block => block.text ?? '').join(separator);
}

export function packNotebookPage(
  page: Pick<NotebookPage, 'title' | 'content' | 'blocks' | 'createdAt' | 'updatedAt'>,
  separator: string, resolveImage: (uri: string) => string,
): PortablePage {
  const blocks = page.blocks.map(({ id: _id, uri, ...block }): PortableBlock => {
    if (block.type !== 'image' && uri === undefined) return block;
    if (block.type !== 'image' || !uri || !/^media\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]{2,8}$/u.test(uri)) throw new NotebookJsonError('image');
    return { ...block, imageId: resolveImage(uri) };
  });
  const result = { title: page.title, blocks, createdAt: page.createdAt, updatedAt: page.updatedAt };
  return page.content === notebookPlainText(result, separator) ? result : { ...result, content: page.content };
}
