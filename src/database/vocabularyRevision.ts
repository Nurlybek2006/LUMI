let revision = 0;
export const vocabularyRevision = () => revision;
export const markVocabularyChanged = () => { revision += 1; };
