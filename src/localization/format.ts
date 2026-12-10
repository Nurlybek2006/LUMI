import { languages } from './catalog.ts';
const patterns = {
  imageMissing:['Жазба суреті табылмады: {0}','Изображение записи не найдено: {0}','Entry image not found: {0}'],
  integrity:['Файл бүтіндігі тексерілмеді: {0}','Файл не прошёл проверку целостности: {0}','File integrity check failed: {0}'],
  imageNotBackedUp:['Сурет файлы сақтық көшірмеде жоқ: {0}','В копии отсутствует изображение: {0}','Image missing from backup: {0}'],
  incompleteImage:['Сурет файлы толық жазылмады: {0}','Изображение записано не полностью: {0}','Incomplete image file: {0}'],
  restoreImage:['Сурет файлы қалпына келмеді: {0}','Не удалось восстановить изображение: {0}','Could not restore image: {0}'],
  columnCount:['{0} баған болуы керек, {1} берілді.','Ожидалось столбцов: {0}, получено: {1}.','Expected {0} columns, received {1}.'],
  reviewWords: ["{0} сөзді қайталау","Повторить слова ({0})","Review words ({0})"],
  readyWords: ["{0} сөз дайын","Готово к повторению: {0}","Ready for review: {0}"],
  saveError: ["Сақтау қатесі: {0}","Ошибка сохранения: {0}","Save error: {0}"],
  blockText: ["{0} мәтіні","Текст блока {0}","{0} text"],
  taskProgress: ["{0} тапсырма · {1} орындалды","Задач: {0} · Выполнено: {1}","Tasks: {0} · Completed: {1}"],
  editTaskHint: ["{0}, өңдеу. Ұзақ басып өшіру","{0}. Нажмите для изменения, удерживайте для удаления.","{0}. Tap to edit, hold to delete."],
  carryTasks: ["{0} аяқталмаған тапсырма {1} күніне көшіріледі.","Перенести незавершённые дела ({0}) на {1}.","Move unfinished tasks ({0}) to {1}."],
  wordsAdded: ["{0} сөз қосылды.","Добавлено слов: {0}.","Words added: {0}."],
  wordsUpdated: ["{0} сөз қосылды немесе жаңартылды.","Добавлено или обновлено слов: {0}.","Words added or updated: {0}."],
  reviewQueue: ["{0} сөз · {1} қайталау күтіп тұр","Слов: {0} · К повторению: {1}","Words: {0} · Due: {1}"],
  nextDate: ["Келесі: {0}","Далее: {0}","Next: {0}"],
  rowError: ["Жол {0}: {1}","Строка {0}: {1}","Row {0}: {1}"],
  bulkMoreRows: ["…және тағы {0} жол","…и ещё строк: {0}","…and {0} more rows"],
  bulkInvalidRows: ["Қатесі бар жолдар: {0}. Оларды түзетіңіз — әйтпесе ешбір сөз сақталмайды.","Строк с ошибками: {0}. Исправьте их — иначе ни одно слово не будет сохранено.","Rows with errors: {0}. Fix them — otherwise no words are saved."],
  previewSave: ["Алдын ала көру және сақтау ({0})","Проверить и сохранить ({0})","Preview and save ({0})"],
  calendarTasks: [", {0} тапсырма",", задач: {0}",", tasks: {0}"],
  pageWords: ["{0} бет • {1} сөз","Страниц: {0} · Слов: {1}","Pages: {0} · Words: {1}"],
  pageCount: ["{0} бет","Страниц: {0}","Pages: {0}"],
  pageNumber: ["Бет {0}","Страница {0}","Page {0}"],
  dictionaryPages: ["{0} сөз · {1} бет","Слов: {0} · Страниц: {1}","Words: {0} · Pages: {1}"],
  reviewDate: ["Қайталау: {0}","Повторение: {0}","Review: {0}"],
  openReader: ["{0} оқу режимінде ашу","Открыть {0} для чтения","Open {0} for reading"],
  wordPosition: ["{0} / {1} сөз","Слово {0} из {1}","Word {0} of {1}"],
  reviewResult: ["{0} сөз қайталанды. {1} сөз есіңізде қалды.","Повторено слов: {0}. Удалось вспомнить: {1}.","Words reviewed: {0}. Remembered: {1}."],
  restoreWarning: ["{0} дәптер мен {1} жазба қалпына келтіріледі. Қазіргі кітапхана толығымен ауысады.","Тетрадей: {0}, записей: {1}. При восстановлении текущая библиотека будет заменена.","Notebooks: {0}, entries: {1}. Restoring replaces your current library."],
  restoreResult: ["{0} дәптер және {1} жазба қалпына келді.","Восстановлено тетрадей: {0}, записей: {1}.","Restored notebooks: {0}, entries: {1}."],
  megabytes: ["{0} МБ","{0} МБ","{0} MB"],
  activityTotals: ["{0} жазба · {1} тапсырма · {2} сөз","Записей: {0} · Задач: {1} · Слов: {2}","Entries: {0} · Tasks: {1} · Words: {2}"],
  taskCount: ["{0} іс","Задач: {0}","Tasks: {0}"],
  tableRow: ["{0}, {1}-жол","{0}, строка {1}","{0}, row {1}"],
  usageSince: ["Есеп {0} бастап жүргізіледі","Учёт ведётся с {0}","Tracked since {0}"],
  usageDay: ["{0}: {1}","{0}: {1}","{0}: {1}"],
} as const;
export function formatNumber(language: string | null | undefined, value: number): string {
  const locale = language && Object.hasOwn(languages, language) ? language : 'en';
  if (typeof Intl === 'undefined' || typeof Intl.NumberFormat !== 'function') return String(value);
  return new Intl.NumberFormat(locale).format(value);
}

export function formatMessage(language: string | null | undefined, key:keyof typeof patterns,...values:(number|string)[]) {
  const text = patterns[key][language==='kk' ? 0 : language==='ru' ? 1 : 2];
  return text.replace(/\{(\d+)\}/g, (_,position:string) => {
    const value=values[Number(position)];
    return typeof value==='number' ? formatNumber(language, value) : value ?? '';
  });
}
const nouns = {
  tasks: ['тапсырма','задача','задачи','задач','task','tasks'],
  entries: ['жазба','запись','записи','записей','entry','entries'],
  pages: ['бет','страница','страницы','страниц','page','pages'],
  words: ['сөз','слово','слова','слов','word','words'],
  results: ['нәтиже','результат','результата','результатов','result','results'],
  days: ['белсенді күн','активный день','активных дня','активных дней','active day','active days'],
  seconds: ['секунд','секунда','секунды','секунд','second','seconds']
} as const;
export function countLabel(language: string | null | undefined, key:keyof typeof nouns, count:number) {
  const row = nouns[key];
  if (language === 'kk') return row[0];
  if (language === 'ru') {
    // These labels are for counts. Keep decimal values on the existing generic form.
    if (!Number.isInteger(count)) return row[3];
    const lastDigit = Math.abs(count) % 10;
    const lastTwoDigits = Math.abs(count) % 100;
    if (lastTwoDigits >= 11 && lastTwoDigits <= 14) return row[3];
    if (lastDigit === 1) return row[1];
    if (lastDigit >= 2 && lastDigit <= 4) return row[2];
    return row[3];
  }
  return count === 1 ? row[4] : row[5];
}
