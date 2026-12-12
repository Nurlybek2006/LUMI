import type { ThemeId } from '../types/models.ts';
import { contrastRatio } from '../services/appearance.ts';

export const coverColors = {
  white: '#FFFFFF', black: '#171717', gray: '#808080', silver: '#C0C0C0',
  red: '#C62828', crimson: '#DC143C', burgundy: '#800020', pink: '#EFA5B8',
  fuchsia: '#D946A8', orange: '#EF6C00', peach: '#FFD0B0', yellow: '#F4D03F',
  gold: '#C9A227', beige: '#D8C3A5', brown: '#956744', darkBrown: '#493025',
  green: '#388E3C', lightGreen: '#A5D66A', emerald: '#168A65', olive: '#808040',
  lightBlue: '#87CEEB', blue: '#4169A8', darkBlue: '#203A5E', purple: '#7952A3',
} as const;
export type CoverColor = keyof typeof coverColors;
export const coverColorIds = Object.keys(coverColors) as CoverColor[];
export const coverIconIds = ['snowflake', 'moon', 'sun', 'star', 'dot', 'lightbulb', 'code', 'book', 'calendar', 'languages', 'heart', 'target'] as const;
export type CoverIcon = (typeof coverIconIds)[number] | 'none';
export type NotebookCover = { color: CoverColor; icon: CoverIcon };
export const defaultNotebookCover = { color: 'white', icon: 'none' } as const satisfies NotebookCover;
export const notebookCoverInk = (background: string) => contrastRatio('#FFFFFF', background) >= contrastRatio('#000000', background) ? '#FFFFFF' : '#000000';

const legacyCovers = {
  classic: { color: 'darkBrown', icon: 'star' },
  halloween: { color: 'black', icon: 'moon' },
  winter: { color: 'blue', icon: 'snowflake' },
  creative: { color: 'burgundy', icon: 'sun' },
  midnight: { color: 'darkBlue', icon: 'star' },
  warm: { color: 'brown', icon: 'dot' },
} as const satisfies Record<ThemeId, NotebookCover>;

export function resolveNotebookCover(theme: unknown, color?: unknown, icon?: unknown): NotebookCover {
  const fallback = typeof theme === 'string' && Object.hasOwn(legacyCovers, theme)
    ? legacyCovers[theme as ThemeId] : defaultNotebookCover;
  return {
    color: typeof color === 'string' && Object.hasOwn(coverColors, color) ? color as CoverColor : fallback.color,
    icon: icon === 'none' || coverIconIds.includes(icon as Exclude<CoverIcon, 'none'>) ? icon as CoverIcon : fallback.icon,
  };
}

const choices = Object.entries(legacyCovers);
export const migrateNotebookCovers = `
  ALTER TABLE notebooks ADD COLUMN cover_color_id TEXT;
  ALTER TABLE notebooks ADD COLUMN cover_icon_id TEXT;
  UPDATE notebooks SET
    cover_color_id=CASE theme_id ${choices.map(([theme, cover]) => `WHEN '${theme}' THEN '${cover.color}'`).join(' ')} ELSE 'white' END,
    cover_icon_id=CASE theme_id ${choices.map(([theme, cover]) => `WHEN '${theme}' THEN '${cover.icon}'`).join(' ')} ELSE 'none' END;
`;

export const NOTEBOOK_TITLE_LIMIT = 20;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined;
const combining = /^\p{M}$/u;
const regionalIndicator = /^\p{Regional_Indicator}$/u;
const emojiModifier = /^\p{Emoji_Modifier}$/u;

function titleCharacters(value: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(value), ({ segment }) => segment);
  const result: string[] = [];
  let indicators = 0;
  for (const character of value) {
    const previous = result.at(-1);
    const regional = regionalIndicator.test(character);
    if (previous && (combining.test(character) || emojiModifier.test(character) || character === '\u200D' ||
      previous.endsWith('\u200D') || (regional && indicators % 2 === 1))) {
      result[result.length - 1] += character;
    } else {
      result.push(character);
    }
    indicators = regional ? indicators + 1 : 0;
  }
  return result;
}

export const notebookTitleLength = (value: string): number => titleCharacters(value).length;
export function notebookTitleProblem(value: string, original?: string) {
  if (value === original) return undefined;
  if (!value.trim()) return 'coverTitleRequired' as const;
  return notebookTitleLength(value) > NOTEBOOK_TITLE_LIMIT ? 'coverTitleLimit' as const : undefined;
}

export function limitNotebookTitleInput(next: string, current: string, original?: string): string {
  if (next === original) return next;
  const characters = titleCharacters(next);
  if (characters.length <= NOTEBOOK_TITLE_LIMIT || characters.length < notebookTitleLength(current)) return next;
  return notebookTitleLength(current) > NOTEBOOK_TITLE_LIMIT ? current : characters.slice(0, NOTEBOOK_TITLE_LIMIT).join('');
}
