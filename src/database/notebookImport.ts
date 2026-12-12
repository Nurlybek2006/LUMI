import type { EntryBlock } from '../types/models.ts';
import { notebookPlainText, type NotebookJson, type PortablePage } from '../services/notebookJson.ts';
import { normalizeLegacyLanguageOrder, normalizeLegacyTranslationCodes } from '../utils/vocabularyLanguages.ts';
import { markVocabularyChanged } from './vocabularyRevision.ts';
import { resolveNotebookCover } from '../utils/notebookCover.ts';
import { insertNotebookMetadata } from './notebookMetadata.ts';

type Value = string | number | null;
interface ImportConnection {
  runAsync(sql: string, ...params: Value[]): Promise<unknown>;
}
interface ImportDatabase {
  withExclusiveTransactionAsync(task: (txn: ImportConnection) => Promise<void>): Promise<void>;
}

export async function insertImportedNotebook(
  db: ImportDatabase, document: NotebookJson, images: ReadonlyMap<string, string>, uuid: () => string,
): Promise<string> {
  const book = document.notebook;
  const cover = resolveNotebookCover(book.themeId, book.cover?.color, book.cover?.icon);
  const notebookId = uuid();
  const now = new Date().toISOString();
  const mimeByPath = new Map(document.images.map(image => [images.get(image.id), image.mimeType]));
  function blocksFor(page: PortablePage): EntryBlock[] {
    return page.blocks.map(({ imageId, ...block }) => {
      const uri = imageId ? images.get(imageId) : undefined;
      if (imageId && !uri) throw new Error('Missing staged notebook image');
      return { ...block, id: uuid(), ...(uri ? { uri } : {}) };
    });
  }

  await db.withExclusiveTransactionAsync(async txn => {
    await insertNotebookMetadata(txn, { ...book, cover, id: notebookId, timestamp: now });
    for (const [order, page] of book.pages.entries()) {
      const pageId = uuid();
      const blocks = blocksFor(page);
      await txn.runAsync(
        'INSERT INTO notebook_pages(id,notebook_id,title,content,blocks_json,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        pageId, notebookId, page.title, page.content ?? notebookPlainText(page, '\n\n'), JSON.stringify(blocks),
        order, page.createdAt ?? now, page.updatedAt ?? now,
      );
      const paths = new Set(blocks.flatMap(block => block.uri ? [block.uri] : []));
      for (const path of paths) await txn.runAsync('INSERT INTO notebook_page_media(page_id,relative_path) VALUES(?,?)', pageId, path);
    }
    for (const entry of book.journalEntries) {
      const entryId = uuid();
      const blocks = blocksFor(entry);
      await txn.runAsync(
        'INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,mood,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
        entryId, notebookId, entry.date, entry.title, entry.content ?? notebookPlainText(entry, '\n'), JSON.stringify(blocks),
        entry.mood, JSON.stringify(entry.tags), entry.createdAt ?? now, entry.updatedAt ?? now,
      );
      for (const [order, block] of blocks.entries()) {
        await txn.runAsync(
          'INSERT INTO entry_blocks(id,entry_id,block_order,block_type,payload_json) VALUES(?,?,?,?,?)',
          block.id, entryId, order, block.type, JSON.stringify(block),
        );
      }
      const paths = new Set(blocks.flatMap(block => block.uri ? [block.uri] : []));
      for (const path of paths) {
        await txn.runAsync('INSERT INTO media_assets(id,entry_id,relative_path,mime_type,created_at) VALUES(?,?,?,?,?)', uuid(), entryId, path, mimeByPath.get(path) ?? null, now);
      }
    }
    for (const [order, task] of book.tasks.entries()) {
      await txn.runAsync(
        'INSERT INTO tasks(id,notebook_id,task_date,title,priority,due_time,completed,sort_order,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        uuid(), notebookId, task.date, task.title, task.priority, task.dueTime, Number(task.completed), order, task.createdAt ?? now,
      );
    }
    for (const [order, language] of normalizeLegacyLanguageOrder(book.vocabulary.languages).entries()) {
      await txn.runAsync('INSERT INTO vocabulary_notebook_languages(notebook_id,language_code,display_order) VALUES(?,?,?)', notebookId, language, order);
    }
    for (const word of book.vocabulary.words) {
      const wordId = uuid();
      const translations = normalizeLegacyTranslationCodes(word.translations);
      const [source, translation] = translations;
      if (!source || !translation) throw new Error('Missing vocabulary translations');
      const details = [word.example, word.exampleTranslation, word.notes];
      const learning = [Number(word.favorite), Number(word.learned), word.repetitions, word.nextReview, word.createdAt ?? now];
      await txn.runAsync(
        'INSERT INTO vocabulary_entries(id,notebook_id,example,example_translation,notes,tags_json,favorite,learned,repetitions,next_review,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        wordId, notebookId, ...details, JSON.stringify(word.tags), ...learning, now,
      );
      await txn.runAsync(
        'INSERT INTO vocabulary_words(id,source,translation,source_language,target_language,example,example_translation,notes,favorite,learned,repetitions,next_review,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        wordId, source.value, translation.value, source.languageCode, translation.languageCode, ...details, ...learning,
      );
      for (const [order, item] of translations.entries()) {
        await txn.runAsync('INSERT INTO vocabulary_translations(id,entry_id,language_code,value,display_order) VALUES(?,?,?,?,?)', uuid(), wordId, item.languageCode, item.value, order);
      }
    }
  });
  if (book.vocabulary.words.length) markVocabularyChanged();
  return notebookId;
}
