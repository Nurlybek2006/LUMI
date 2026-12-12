import { serviceLabels } from './serviceLabels.ts';
import { interfaceLabels } from './interfaceLabels.ts';
import { kk } from './kk.ts';
import { ru } from './ru.ts';
import { en } from './en.ts';
import { gamesLabels, gamesTabLabels } from './gamesLabels.ts';
import { gameHubKeys, gameHubLabels, type GameHubKey } from './gameHubLabels.ts';
import { coverMessageKeys, coverMessages, type CoverMessageKey } from './notebookCoverLabels.ts';

export const languages = { kk:'Қазақша', ru:'Русский', en:'English', uz:'O‘zbekcha', ky:'Кыргызча', uk:'Українська', az:'Azərbaycanca', tg:'Тоҷикӣ', be:'Беларуская', hy:'Հայերեն', ka:'ქართული', tk:'Türkmençe', fr:'Français', es:'Español', pt:'Português', de:'Deutsch', tr:'Türkçe', 'zh-Hans':'简体中文' } as const;
export type Language = keyof typeof languages;
const labels = {
  ...gamesLabels,
  ...serviceLabels,
  ...interfaceLabels,
  shelf: ["Сөре","Полка","Shelf"],
  editor: ["Редактор","Редактор","Editor"],
  more: ["Тағы","Ещё","More"],
  language: ["Қолданба тілі","Язык приложения","App language"],
  cancel: ["Болдырмау","Отмена","Cancel"],
  close: ["Жабу","Закрыть","Close"],
  back: ["Артқа","Назад","Back"],
  next: ["Келесі","Далее","Next"],
  previous: ["Алдыңғы","Назад","Previous"],
  done: ["Дайын","Готово","Done"],
  delete: ["Өшіру","Удалить","Delete"],
  confirm: ["Растау","Подтвердить","Confirm"],
  edit: ["Өңдеу","Изменить","Edit"],
  dayPlan: ["Күн жоспары","План на день","Day planner"],
  progress: ["Орындалу барысы","Прогресс","Progress"],
  taskList: ["Істер тізімі","Список дел","Task list"],
  addTask: ["Тапсырма қосу","Добавить задачу","Add task"],
  editTask: ["Тапсырманы өзгерту","Изменить задачу","Edit task"],
  newTask: ["Жаңа тапсырма","Новая задача","New task"],
  taskName: ["Іс атауы","Название задачи","Task name"],
  taskExample: ["Мысалы, 20 минут кітап оқу","Например, читать 20 минут","For example, read for 20 minutes"],
  important: ["Маңызды","Важно","Important"],
  importantTask: ["Маңызды тапсырма","Важная задача","Important task"],
  noTasks: ["Бұл күнге тапсырма жоқ","На этот день нет задач","No tasks for this day"],
  remind: ["Еске салу","Напомнить","Remind me"],
  reminders: ["Еске салулар","Напоминания","Reminders"],
  saving: ["Сақталуда…","Сохранение…","Saving…"],
  time: ["Уақыт таңдау","Выбрать время","Choose time"],
  hour: ["Сағат","Час","Hour"],
  minute: ["Минут","Минута","Minute"],
  noTime: ["Уақытсыз","Без времени","No time"],
  future: ["Еске салу үшін алдағы уақытты таңдаңыз.","Выберите время в будущем.","Choose a future time for your reminder."],
  permission: ["Хабарламаға рұқсат беру үшін құрылғы баптауын ашыңыз","Откройте настройки устройства и разрешите уведомления","Open device settings to allow notifications"],
  late: ["Android қуат үнемдеу режимінде хабарлама кешігуі мүмкін.","В режиме энергосбережения Android уведомление может задержаться.","Android battery saver may delay reminders."],
  scheduled: ["Еске салу жоспарланды.","Напоминание запланировано.","Reminder scheduled."],
  week: ["Апта","Неделя","Week"],
  month: ["Ай","Месяц","Month"],
  weekView: ["Апталық","Неделя","Weekly"],
  monthView: ["Айлық","Месяц","Monthly"],
  task: ["Тапсырма","Задача","Task"],
  allTasks: ["Барлық тапсырма","Все задачи","All tasks"],
  openPlan: ["Жоспарды ашу","Открыть план","Open planner"],
  editPlan: ["Жоспарды өңдеу","Изменить план","Edit plan"],
  stats: ["Статистика","Статистика","Statistics"],
  history: ["Тапсырмалар тарихы мен статистика","История задач и статистика","Task history and statistics"],
  carry: ["Орындалмағанды ертеңге көшіру","Перенести незавершённые на завтра","Move unfinished tasks to tomorrow"],
  security: ["Қауіпсіздік және құпиялылық","Безопасность и конфиденциальность","Security and privacy"],
  pinLock: ["PIN құлпы","Блокировка по PIN","PIN lock"],
  changePin: ["PIN өзгерту","Изменить PIN","Change PIN"],
  currentPin: ["Қазіргі PIN-ді енгізіңіз","Введите текущий PIN","Enter current PIN"],
  newPin: ["Жаңа төрт сандық PIN енгізіңіз","Введите новый четырёхзначный PIN","Enter a new four-digit PIN"],
  repeatPin: ["PIN-ді қайталаңыз","Повторите PIN","Confirm your PIN"],
  badPin: ["PIN қате.","Неверный PIN.","Incorrect PIN."],
  mismatch: ["PIN сәйкес келмеді. Қайта бастаңыз.","PIN не совпадает. Попробуйте снова.","PINs do not match. Try again."],
  enterPin: ["PIN енгізіңіз.","Введите PIN.","Enter your PIN."],
  welcome: ["Қош келдіңіз","Добро пожаловать","Welcome"],
  unlockHint: ["Жеке кеңістігіңізді ашу үшін PIN енгізіңіз","Введите PIN для входа","Enter your PIN to unlock"],
  biometric: ["Биометрия","Биометрия","Biometrics"],
  biometricUnlock: ["Биометриялық ашу","Вход по биометрии","Biometric unlock"],
  autoLock: ["Автоматты құлыптау","Автоблокировка","Auto-lock"],
  appearance: ["Көрініс","Оформление","Appearance"],
  appAppearance: ["Қолданба көрінісі","Оформление приложения","App appearance"],
  light: ["Жарық","Светлая","Light"],
  dark: ["Қараңғы","Тёмная","Dark"],
  system: ["Жүйемен","Системная","System"],
  motion: ["Қимылды азайту","Уменьшить движение","Reduce motion"],
  animation: ["Кітап анимациясы","Анимация книги","Page animation"],
  backup: ["Сақтық көшірме","Резервная копия","Backup"],
  daily: ["Күнделікті еске салу","Ежедневное напоминание","Daily reminder"],
  dictionary: ["Сөздер қоржыны","Словарь","Word collection"],
  translations: ["Аудармалар","Переводы","Translations"],
  review: ["Сөз қайталау","Повторение слов","Word review"],
  firstWord: ["Алғашқы сөзді қосу","Добавить первое слово","Add your first word"],
  newNotebook: ["Жаңа дәптер","Новая тетрадь","New notebook"],
  notebook: ["Дәптер","Тетрадь","Notebook"],
  notebooks: ["Сіздің дәптерлеріңіз","Ваши тетради","Your notebooks"],
  pages: ["Дәптер беттері","Страницы тетради","Notebook pages"],
  newPage: ["Жаңа бет","Новая страница","New page"],
  pageTitle: ["Бет атауы","Название страницы","Page title"],
  read: ["Оқу","Читать","Read"],
  readEdit: ["Көру және өңдеу","Просмотр и редактирование","View and edit"],
  addPage: ["Жаңа бет қосу","Добавить страницу","Add page"],
  write: ["Жазба редакторы","Редактор записей","Entry editor"],
  searching: ["Іздеп жатыр…","Поиск…","Searching…"],
  noResults: ["Нәтиже табылмады","Ничего не найдено","No results"],
  privateSpace: ["Жеке кеңістік","Личное пространство","Personal space"],
  quickAdd: ["Жылдам қосу","Быстрое добавление","Quick add"],
  unsaved: ["Өзгерістер сақталмады","Есть несохранённые изменения","Unsaved changes"],
  discard: ["Сақтамай жабу","Закрыть без сохранения","Discard changes"],
  discardPrompt: ["Сақтамай жабу керек пе?","Закрыть без сохранения?","Close without saving?"],
  deleteTask: ["Тапсырманы өшіру керек пе?","Удалить задачу?","Delete task?"],
  allWords: ["Барлық сөз","Все слова","All words"],
  learned: ["Үйренілген","Изучено","Learned"],
  loading: ["Жүктелуде…","Загрузка…","Loading…"],
  formatText: ["Белгіленген мәтінді пішімдеу","Формат выделенного текста","Format selected text"],
  addImage: ["Сурет қосу","Добавить изображение","Add image"],
  tools: ["Құралдар","Инструменты","Tools"],
  about: ["Қолданба туралы","О приложении","About the app"],
  linkOpenFailed: ["Сілтемені ашу мүмкін болмады","Не удалось открыть ссылку","Could not open the link"],
  appUsage: ["Қосымшадағы белсенділік","Активность в приложении","Time in LUMI"],
  usageToday: ["Бүгін","Сегодня","Today"],
  usageMonthTotal: ["Айдағы барлығы","Всего за месяц","Month total"],
  usageAverage: ["Күніне орташа","В среднем за день","Daily average"],
  usageLess: ["Аз","Меньше","Less"],
  usageMore: ["Көп","Больше","More"],
  usageNoData: ["Белсенділік тіркелмеген","Активность не зафиксирована","No activity recorded"],
  usageFuture: ["Бұл күн әлі келген жоқ","Этот день ещё не наступил","This day hasn't come yet"],
  usageHint: ["Тек LUMI экранда ашық тұрған уақыт есептеледі. Деректер тек осы құрылғыда сақталады.","Учитывается только время, когда LUMI открыт на экране. Данные хранятся только на этом устройстве.","Only time with LUMI open on screen is counted. Data stays on this device."],
  previousMonth: ["Алдыңғы ай","Предыдущий месяц","Previous month"],
  nextMonth: ["Келесі ай","Следующий месяц","Next month"],
  contentActivity: ["Жазба, жоспар және сөздік белсенділігі","Записи, задачи и повторение слов","Entries, tasks and word reviews"],
} as const;
export type MessageKey = keyof typeof kk | keyof typeof labels | GameHubKey | CoverMessageKey;
// Languages with partial coverage use English for missing interface messages.
const navigationKeys = ['shelf','editor','planner','vocabulary','more','settings','language','calendar','save','cancel'] as const;
const navigation: Partial<Record<Language,readonly [string,string,string,string,string,string,string,string,string,string]>> = {
  uz:['Javon','Muharrir','Reja','Lug‘at','Yana','Sozlamalar','Ilova tili','Taqvim','Saqlash','Bekor qilish'],
  ky:['Текче','Редактор','План','Сөздүк','Дагы','Жөндөөлөр','Колдонмонун тили','Жылнаама','Сактоо','Жокко чыгаруу'],
  uk:['Полиця','Редактор','План','Словник','Ще','Налаштування','Мова застосунку','Календар','Зберегти','Скасувати'],
  az:['Rəf','Redaktor','Plan','Lüğət','Daha çox','Ayarlar','Tətbiqin dili','Təqvim','Saxla','Ləğv et'],
  tg:['Раф','Муҳаррир','Нақша','Луғат','Бештар','Танзимот','Забони барнома','Тақвим','Сабт','Бекор кардан'],
  be:['Паліца','Рэдактар','План','Слоўнік','Яшчэ','Налады','Мова праграмы','Каляндар','Захаваць','Скасаваць'],
  hy:['Դարակ','Խմբագրիչ','Պլան','Բառարան','Ավելին','Կարգավորումներ','Հավելվածի լեզու','Օրացույց','Պահպանել','Չեղարկել'],
  ka:['თარო','რედაქტორი','გეგმა','ლექსიკონი','მეტი','პარამეტრები','აპის ენა','კალენდარი','შენახვა','გაუქმება'],
  tk:['Tekje','Redaktor','Meýilnama','Sözlük','Ýene','Sazlamalar','Programma dili','Senenama','Ýatda sakla','Ýatyr'],
  fr:['Étagère','Éditeur','Planning','Dictionnaire','Plus','Réglages','Langue de l’application','Calendrier','Enregistrer','Annuler'],
  es:['Estantería','Editor','Planificador','Diccionario','Más','Ajustes','Idioma de la aplicación','Calendario','Guardar','Cancelar'],
  pt:['Estante','Editor','Agenda','Dicionário','Mais','Configurações','Idioma do aplicativo','Calendário','Salvar','Cancelar'],
  de:['Regal','Editor','Planer','Wörterbuch','Mehr','Einstellungen','App-Sprache','Kalender','Speichern','Abbrechen'],
  tr:['Raf','Düzenleyici','Planlayıcı','Sözlük','Diğer','Ayarlar','Uygulama dili','Takvim','Kaydet','İptal'],
  'zh-Hans':['书架','编辑器','计划','词典','更多','设置','应用语言','日历','保存','取消']
};
const base = { kk, ru, en };
export function translate(language:Language, key:MessageKey):string {
  const coverLabel = coverMessageKeys.indexOf(key as CoverMessageKey);
  if (coverLabel >= 0) return coverMessages[language][coverLabel]!;
  const gameLabel = gameHubKeys.indexOf(key as GameHubKey);
  if (gameLabel >= 0) return gameHubLabels[language][gameLabel]!;
  if (key === 'games' && language !== 'kk' && language !== 'ru' && language !== 'en') return gamesTabLabels[language];
  const index = navigationKeys.findIndex(k => k === key);
  const localized = index < 0 ? undefined : navigation[language]?.[index];
  if (localized) return localized;
  const primary = language === 'kk' || language === 'ru' ? language : 'en';
  if (key in labels) return labels[key as keyof typeof labels][primary === 'kk' ? 0 : primary === 'ru' ? 1 : 2];
  return base[primary][key as keyof typeof kk];
}
