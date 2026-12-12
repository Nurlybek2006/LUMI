import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { listVocabularyPage } from '@/database/repository';
import { countVocabularyMatches, vocabularyCounts, VOCABULARY_PAGE_SIZE, type VocabularySelection } from '@/database/vocabularyQueries';
import { vocabularyRevision } from '@/database/vocabularyRevision';
import type { VocabularyWord } from '@/types/models';

type Pages = {
  selection: VocabularySelection;
  revision: number;
  rows: VocabularyWord[];
  total: number;
  matching: number;
  legacy: number;
  offset: number;
  loading: boolean;
  failed: boolean;
};

export function useVocabularyPages(selection: VocabularySelection, includeLegacy = true) {
  const db = useSQLiteContext();
  const active = useRef<Pages | null>(null);
  const summary = useRef<{ key: string; value: Awaited<ReturnType<typeof vocabularyCounts>> } | undefined>(undefined);
  const [view, setView] = useState<Pages | null>(null);

  const refresh = useCallback(async () => {
    const { notebookId, includeUnassigned, today } = selection;
    const scope = { ...(notebookId ? { notebookId } : {}), ...(includeUnassigned ? { includeUnassigned } : {}), today };
    const revision = vocabularyRevision();
    const key = JSON.stringify([notebookId, includeUnassigned, today, revision, includeLegacy]);
    const cachedSummary = summary.current?.key === key ? summary.current.value : undefined;
    const current: Pages = { selection, revision, rows: [], total: cachedSummary?.total ?? 0, matching: 0, legacy: cachedSummary?.legacy ?? 0, offset: 0, loading: true, failed: false };
    active.current = current;
    setView({ ...current });
    try {
      const [rows, counts, filtered] = await Promise.all([
        listVocabularyPage(db, selection, 0),
        cachedSummary ?? vocabularyCounts(db, scope, includeLegacy),
        selection.query || (selection.filter && selection.filter !== 'all') ? countVocabularyMatches(db, selection) : null,
      ]);
      if (active.current !== current) return;
      summary.current = { key, value: counts };
      Object.assign(current, { rows, total: counts.total, legacy: counts.legacy, matching: filtered ?? counts.total, offset: rows.length });
    } catch {
      current.failed = true;
    } finally {
      current.loading = false;
      if (active.current === current) setView({ ...current });
    }
  }, [db, includeLegacy, selection]);

  useFocusEffect(useCallback(() => {
    const current = active.current;
    if (current?.selection !== selection || current.revision !== vocabularyRevision()) void refresh();
  }, [refresh, selection]));

  const loadMore = useCallback(async () => {
    const current = active.current;
    if (!current || current.selection !== selection || current.loading || current.offset >= current.matching) return;
    if (current.revision !== vocabularyRevision()) { await refresh(); return; }
    current.loading = true;
    current.failed = false;
    setView({ ...current });
    try {
      const rows = await listVocabularyPage(db, selection, current.offset);
      if (active.current !== current) return;
      if (current.revision !== vocabularyRevision()) { await refresh(); return; }
      const existing = new Set(current.rows.map((word) => word.id));
      current.rows = [...current.rows, ...rows.filter((word) => !existing.has(word.id))];
      current.offset += rows.length;
      if (rows.length < VOCABULARY_PAGE_SIZE) current.matching = current.offset;
    } catch {
      current.failed = true;
    } finally {
      current.loading = false;
      if (active.current === current) setView({ ...current });
    }
  }, [db, refresh, selection]);

  const visible = view?.selection === selection ? view : null;
  return { rows: visible?.rows, total: visible?.total ?? 0, matching: visible?.matching ?? 0, legacy: visible?.legacy ?? 0,
    loading: visible?.loading ?? true, failed: visible?.failed ?? false,
    hasMore: !!visible && visible.offset < visible.matching, refresh, loadMore };
}
