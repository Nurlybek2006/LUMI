import type { MessageKey } from '../localization/catalog.ts';
import type { VocabularyFilter } from '../database/vocabularyQueries.ts';

export const games = [
  { id: 'voice', title: 'voiceChallenge', description: 'gameVoiceDescription', route: '/(tabs)/games/voice' },
  { id: 'flashcards', title: 'gameFlashcards', description: 'gameFlashcardDescription', route: '/(tabs)/games/flashcards' },
] as const;

export type GameId = (typeof games)[number]['id'];
export const reviewModes = {
  due: 'gameModeDue', all: 'gameModeAll', favorite: 'gameModeFavorites', unlearned: 'gameModeUnlearned',
} as const satisfies Partial<Record<VocabularyFilter, MessageKey>>;
export type ReviewMode = keyof typeof reviewModes;

export function reviewMode(value: unknown): ReviewMode {
  return typeof value === 'string' && Object.hasOwn(reviewModes, value) ? value as ReviewMode : 'due';
}
