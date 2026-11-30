import { currentMessage as msg, useTranslation, useLanguage } from '@/localization/useLanguage';
import { useCallback, useState } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookOpen, CalendarDays, ChevronRight, Edit3, FilePlus2, Languages } from 'lucide-react-native';
import { AppScreen, Card, usePaletteStyles, ThemedText as Text, useAppAppearance, ThemedView as View } from '@/components/ui';
import { listEntries, listNotebookPages, listNotebooks } from '@/database/repository';
import type { Palette } from '@/services/appearance';
import { getTheme } from '@/themes/registry';
import type { Entry, Notebook, NotebookPage } from '@/types/models';


type NotebookWithPages = { book: Notebook; pages: NotebookPage[]; entries: Entry[] };

export default function EditorHome() {
  const typeLabels = { general: msg('uiGeneralNotebook'), journal: msg('journal'), vocabulary: msg('vocabulary'), planner: msg('planner') } as const;
  const t = useTranslation();
  const locale = useLanguage(state => state.language);
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const db = useSQLiteContext(); const [items, setItems] = useState<NotebookWithPages[]>([]);
  const refresh = useCallback(async () => {
    const books = await listNotebooks(db);
    const results = await Promise.all(books.map(async (book) => ({ book, pages: book.type === 'general' || book.type === 'vocabulary' || book.type === 'planner' ? await listNotebookPages(db, book.id) : [], entries: book.type === 'journal' ? await listEntries(db, book.id) : [] })));
    setItems(results);
  }, [db]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const openEditor = (item: NotebookWithPages, page?: NotebookPage) => {
    const { book } = item;
    if (book.type === 'general') router.push({ pathname: '/notebook/[id]/edit', params: { id: book.id, ...(page ? { pageId: page.id } : {}) } });
    else if (book.type === 'journal') router.push({ pathname: '/(tabs)/journal', params: { notebookId: book.id } });
    else if (book.type === 'vocabulary') router.push({ pathname: '/(tabs)/vocabulary', params: { notebookId: book.id } });
    else router.push({ pathname: '/(tabs)/planner', params: { notebookId: book.id } });
  };
  return <AppScreen title={t('editor')} subtitle={msg('uiChooseANotebookToEdit')} right={<TouchableOpacity style={styles.calendarButton} accessibilityRole="button" accessibilityLabel={msg('uiOpenCalendar')} onPress={() => router.push('/calendar')}><CalendarDays size={20} color={palette.icon} /></TouchableOpacity>}>
    <View style={styles.list}>
      {items.map((item) => { const { book, pages, entries } = item; const theme = getTheme(book.themeId); const Icon = book.type === 'vocabulary' ? Languages : BookOpen; return <Card key={book.id} style={styles.card}>
        <View style={styles.row}><View style={[styles.cover, { backgroundColor: theme.cover }]}><Icon size={19} color="#FFF9F1" /></View><View style={{ flex: 1 }}><Text style={styles.title}>{book.title}</Text><Text style={styles.subtitle}>{typeLabels[book.type]} · {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(book.updatedAt))}</Text></View></View>
        {book.type === 'general' ? <>
          {pages.slice(0, 4).map((page) => <TouchableOpacity key={page.id} style={[styles.pageRow, { borderColor: palette.divider }]} onPress={() => openEditor(item, page)}><Text style={styles.pageName} numberOfLines={1}>{page.title || page.content.slice(0, 55) || msg('uiUntitledPage')}</Text><Edit3 size={14} color={palette.accent} /></TouchableOpacity>)}
          <TouchableOpacity style={styles.action} onPress={() => openEditor(item)}><FilePlus2 size={16} color={palette.accent} /><Text style={styles.actionText}>{t('newPage')}</Text></TouchableOpacity>
        </> : book.type === 'journal' ? <>
          {entries.slice(0, 4).map((entry) => <TouchableOpacity key={entry.id} style={[styles.pageRow, { borderColor: palette.divider }]} onPress={() => router.push({ pathname: '/(tabs)/journal', params: { notebookId: book.id, date: entry.date } })}><Text style={styles.pageName} numberOfLines={1}>{entry.title || entry.content.slice(0, 55) || entry.date}</Text><Text style={styles.entryDate}>{entry.date}</Text></TouchableOpacity>)}
          <TouchableOpacity style={styles.action} onPress={() => openEditor(item)}><FilePlus2 size={16} color={palette.accent} /><Text style={styles.actionText}>{msg('uiTodaySEntry')}</Text></TouchableOpacity>
        </> : <TouchableOpacity style={styles.action} onPress={() => openEditor(item)}><Edit3 size={16} color={palette.accent} /><Text style={styles.actionText}>{msg('uiOpenEditor')}</Text><ChevronRight size={16} color={palette.accent} /></TouchableOpacity>}
      </Card>; })}
      {!items.length ? <View style={styles.empty}><BookOpen size={30} color={palette.accent} /><Text style={styles.title}>{msg('uiNoNotebooksYet')}</Text><Text style={styles.subtitle}>{msg('uiAddANotebookFromTheShelf')}</Text></View> : null}
    </View>
  </AppScreen>;
}

const createStyles = (palette: Palette) => StyleSheet.create({ calendarButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer, borderRadius: 14 }, list: { gap: 12, paddingBottom: 25 }, card: { padding: 13 }, row: { flexDirection: 'row', alignItems: 'center', gap: 11 }, cover: { width: 44, height: 51, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }, title: { color: palette.ink, fontFamily: 'serif', fontSize: 16, fontWeight: '700' }, subtitle: { color: palette.muted, fontSize: 11, marginTop: 4 }, pageRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, entryDate: { color: palette.muted, fontSize: 9 }, pageName: { flex: 1, color: palette.ink, fontSize: 12, marginRight: 8 }, action: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 48, padding: 9, marginTop: 2 }, actionText: { color: palette.accent, fontSize: 12, fontWeight: '700' }, empty: { alignItems: 'center', gap: 8, padding: 30 } });
