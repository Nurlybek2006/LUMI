import type { NotebookType } from '../types/models.ts';
import { currentMessage } from '../localization/useLanguage.ts';
import { notebookTitleProblem, resolveNotebookCover, type NotebookCover } from '../utils/notebookCover.ts';

type NotebookWriter = { runAsync(sql: string, ...values: (string | number)[]): Promise<unknown> };
type NotebookInsert = { id: string; title: string; type: NotebookType; icon: string; themeId: string; cover: NotebookCover; timestamp: string };
export type NotebookMetadataPatch = { title?: string; themeId?: string; cover?: NotebookCover };

export function validateNotebookTitle(title: string): string {
  const problem = notebookTitleProblem(title);
  if (problem) throw new Error(currentMessage(problem));
  return title.trim();
}

/** Imported records keep their original title. App-created records validate it before insertion. */
export async function insertNotebookMetadata(db: NotebookWriter, notebook: NotebookInsert): Promise<void> {
  const { id, title, type, icon, themeId, cover, timestamp } = notebook;
  const safe = resolveNotebookCover(themeId, cover.color, cover.icon);
  await db.runAsync(`INSERT INTO notebooks(id,title,type,icon,theme_id,sort_order,created_at,updated_at,cover_color_id,cover_icon_id)
    SELECT ?,?,?,?,?,COALESCE(MAX(sort_order),-1)+1,?,?,?,? FROM notebooks`,
  id, title, type, icon, themeId, timestamp, timestamp, safe.color, safe.icon);
}

export async function updateNotebookMetadata(db: NotebookWriter, id: string, timestamp: string, patch: NotebookMetadataPatch): Promise<void> {
  const fields: string[] = [];
  const values: string[] = [];
  if (patch.title !== undefined) { fields.push('title=?'); values.push(validateNotebookTitle(patch.title)); }
  if (patch.themeId !== undefined) { fields.push('theme_id=?'); values.push(patch.themeId); }
  if (patch.cover) {
    const safe = resolveNotebookCover(undefined, patch.cover.color, patch.cover.icon);
    fields.push('cover_color_id=?', 'cover_icon_id=?');
    values.push(safe.color, safe.icon);
  }
  if (!fields.length) return;
  await db.runAsync(`UPDATE notebooks SET ${fields.join(',')},updated_at=? WHERE id=?`, ...values, timestamp, id);
}
