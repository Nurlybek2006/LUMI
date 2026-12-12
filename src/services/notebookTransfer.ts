import type { SQLiteDatabase } from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import { getDocumentAsync } from 'expo-document-picker';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import { fromByteArray, toByteArray } from 'base64-js';
import { strToU8 } from 'fflate';
import { getNotebook, listEntries, listNotebookPages, listWords } from '@/database/repository';
import { insertImportedNotebook } from '@/database/notebookImport';
import { localDate } from '@/utils/core';
import type { VocabularyWord } from '@/types/models';
import { fileForRelativePath, withMediaFileLock } from './media';
import { withExternalActivity } from './externalActivity';
import {
  MAX_IMAGE_BYTES, MAX_IMAGES_BYTES, MAX_NOTEBOOK_BYTES, NotebookJsonError, imageExtensions, imageMime,
  packNotebookPage, parseNotebookJson, validateNotebookJson, type NotebookJson, type PortableImage, type PortableTask,
} from './notebookJson';

export async function readNotebookForExport(db: SQLiteDatabase, notebookId: string): Promise<NotebookJson> {
  let snapshot: NotebookJson | undefined;
  const assets = new Map<string, string>();

  function resolveImage(uri: string): string {
    const existing = assets.get(uri);
    if (existing) return existing;
    const imageId = 'image-' + (assets.size + 1);
    assets.set(uri, imageId);
    return imageId;
  }

  await db.withExclusiveTransactionAsync(async txn => {
    const book = await getNotebook(txn, notebookId);
    if (!book) throw new NotebookJsonError('invalid', 'notebook');
    const pages = (await listNotebookPages(txn, notebookId)).map(page => packNotebookPage(page, '\n\n', resolveImage));
    const journalEntries = (await listEntries(txn, notebookId)).map(entry => ({
      ...packNotebookPage(entry, '\n', resolveImage), date: entry.date, mood: entry.mood, tags: entry.tags,
    }));
    const tasks = (await txn.getAllAsync<{ title: string; task_date: string; priority: number; due_time: string | null; completed: number; created_at: string }>(
      'SELECT title,task_date,priority,due_time,completed,created_at FROM tasks WHERE notebook_id=? ORDER BY task_date,sort_order,created_at,id', notebookId,
    )).map((task): PortableTask => ({
      title: task.title, date: task.task_date, priority: task.priority, dueTime: task.due_time, completed: Boolean(task.completed), createdAt: task.created_at,
    }));
    const languages = (await txn.getAllAsync<{ language_code: string }>(
      'SELECT language_code FROM vocabulary_notebook_languages WHERE notebook_id=? ORDER BY display_order,language_code', notebookId,
    )).map(row => row.language_code);
    const words = (await listWords(txn, '', 'due', notebookId, false)).map(packWord);
    snapshot = {
      format: 'lumi-notebook', version: 2, exportedAt: new Date().toISOString(),
      notebook: { title: book.title, type: book.type, themeId: book.themeId, icon: book.icon, cover: book.cover, pages, journalEntries, tasks, vocabulary: { languages, words } },
      images: [],
    };
  });
  if (!snapshot) throw new NotebookJsonError('invalid', 'notebook');

  let totalBytes = 0;
  for (const [path, id] of assets) {
    const file = fileForRelativePath(path);
    if (!file.exists) throw new NotebookJsonError('image');
    if (file.size > MAX_IMAGE_BYTES || totalBytes + file.size > MAX_IMAGES_BYTES) throw new NotebookJsonError('size', 'images');
    const bytes = await file.bytes();
    totalBytes += bytes.length;
    if (bytes.length > MAX_IMAGE_BYTES || totalBytes > MAX_IMAGES_BYTES) throw new NotebookJsonError('size', 'images');
    const mimeType = imageMime(bytes);
    if (!mimeType) throw new NotebookJsonError('image');
    snapshot.images.push({ id, mimeType, base64: fromByteArray(bytes) });
  }
  return validateNotebookJson(snapshot);
}

function packWord(word: VocabularyWord) {
  const translations = word.translations?.length ? word.translations : [
    { languageCode: word.sourceLanguage, value: word.source },
    { languageCode: word.targetLanguage, value: word.translation },
  ];
  return {
    translations: translations.map(({ languageCode, value }) => ({ languageCode, value })),
    example: word.example, exampleTranslation: word.exampleTranslation, notes: word.notes, tags: word.tags ?? [],
    favorite: word.favorite, learned: word.learned, repetitions: word.repetitions, nextReview: word.nextReview, createdAt: word.createdAt,
  };
}

export async function exportNotebookJson(db: SQLiteDatabase, notebookId: string, dialogTitle: string): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error('Native sharing unavailable');
  const document = await readNotebookForExport(db, notebookId);
  const json = JSON.stringify(document, null, 2) + '\n';
  const bytes = strToU8(json);
  if (bytes.length > MAX_NOTEBOOK_BYTES) throw new NotebookJsonError('size');
  const safeTitle = Array.from(document.notebook.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/gu, '')).slice(0, 48).join('') || 'Notebook';
  const folder = new Directory(Paths.cache, 'notebook-exports', randomUUID());
  folder.create({ intermediates: true });
  const file = new File(folder, 'LUMI-Notebook-' + safeTitle + '-' + localDate() + '.json');
  try {
    await file.write(bytes);
    if (file.size !== bytes.length) throw new Error('Incomplete notebook export');
    await withExternalActivity(() => shareAsync(file.uri, { mimeType: 'application/json', dialogTitle }));
  } catch (error) {
    if (folder.exists) folder.delete();
    throw error;
  }
}

async function writeImage(path: string, image: PortableImage) {
  const file = fileForRelativePath(path);
  const bytes = toByteArray(image.base64);
  // create() rejects an existing path, even in the unlikely event of a UUID collision.
  file.create();
  try {
    await file.write(bytes);
    if (file.size !== bytes.length) throw new NotebookJsonError('image');
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
}

export async function importNotebookJson(db: SQLiteDatabase): Promise<string | null> {
  const picked = await withExternalActivity(() => getDocumentAsync({ type: ['application/json', 'text/plain', 'application/octet-stream'], copyToCacheDirectory: true }));
  if (picked.canceled || !picked.assets[0]) return null;
  const asset = picked.assets[0];
  const file = new File(asset.uri);
  let document: NotebookJson;
  try {
    if (!file.exists || file.size <= 0) throw new NotebookJsonError('invalid');
    if ((asset.size ?? 0) > MAX_NOTEBOOK_BYTES || file.size > MAX_NOTEBOOK_BYTES) throw new NotebookJsonError('size');
    document = parseNotebookJson(await file.text());
  } finally {
    if (file.exists && file.uri.startsWith(Paths.cache.uri)) {
      try { file.delete(); } catch { /* A cache copy may already have been released. */ }
    }
  }
  return withMediaFileLock(async () => {
    const images = new Map<string, string>();
    try {
      if (document.images.length) new Directory(Paths.document, 'media').create({ intermediates: true, idempotent: true });
      for (const image of document.images) {
        const path = 'media/' + randomUUID() + '.' + imageExtensions[image.mimeType];
        await writeImage(path, image);
        images.set(image.id, path);
      }
      return await insertImportedNotebook(db, document, images, randomUUID);
    } catch (error) {
      for (const path of images.values()) {
        try { fileForRelativePath(path).delete(); } catch { /* A later media cleanup can reclaim an unreferenced file. */ }
      }
      throw error;
    }
  });
}
