import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { useStored } from './storage';

export type Lang = 'en' | 'he';
export type Theme = 'light' | 'dark';

const en = {
  appTitle: 'Student Dashboard',
  passphrase: 'Passphrase',
  unlock: 'Unlock',
  unlocking: 'Unlocking…',
  lock: 'Lock',
  noDataYet: 'No data yet - run the "Refresh data & deploy" workflow once.',
  wrongPass: 'Wrong passphrase or corrupted data.',
  updated: 'Updated {when}',
  tabOverview: 'Overview',
  tabAssignments: 'Assignments',
  tabCalendar: 'Calendar',
  tabEmails: 'Emails',
  tabWind: 'Wind',
  nextDeadlines: 'Next deadlines',
  todayCard: 'Today',
  windNext24: 'Wind today / next 24h',
  windPeak: '{n} kn peak at {time} ({dir}, gusts {g})',
  kiteable: ' - kiteable!',
  noWind: 'No wind data.',
  latestEmails: 'Latest emails',
  noEmails: 'No emails. (Is email forwarding set up?)',
  nothingDue: 'Nothing due.',
  markedDone: '{n} marked done (hidden).',
  next: 'next',
  overdue: 'overdue',
  inHours: 'in {n}h',
  inDays: 'in {n}d',
  inOneDay: 'in 1d',
  colGust: 'Gust',
  windWeek: 'Wind forecast - next 7 days (daytime)',
  windGoodHours: 'Good wind {from}–{to}',
  windNone: 'No good wind',
  refreshFailed: '{name}: last refresh failed ({err}). Showing older data{from}.',
  from: ' from {when}',
  srcMoodle: 'Moodle',
  srcOutlook: 'Outlook',
  srcGmail: 'Email',
  srcWind: 'Wind',
  srcApple: 'Apple Calendar',
  addTask: '+ Add task',
  taskTitle: 'Title',
  taskSubject: 'Subject',
  taskDue: 'Due date',
  save: 'Save',
  cancel: 'Cancel',
  delete: 'Delete',
  mine: 'Mine',
  other: 'Other',
  subjectNames: 'Subject names',
  subjectNamesHint: 'Type the full name of each course. Saved on this device only.',
  fullName: 'Full name',
  today: 'Today',
  tomorrow: 'Tomorrow',
  noEvents: 'Nothing scheduled in the next 30 days.',
  nothingThisDay: 'Nothing on this day.',
  viewMonth: 'Month',
  viewList: 'List',
  allDay: 'All day',
  deadline: 'Deadline',
  appleOff: 'Apple Calendar is not connected yet (add the APPLE_ICS_URL secret).',
  feedTitle: 'Deadlines in Apple Calendar',
  feedHint: 'Subscribe once and your Moodle deadlines appear in the Calendar app, with a reminder a day before.',
  feedSubscribe: 'Subscribe',
  feedCopy: 'Copy link',
  copied: 'Copied',
  langToggle: 'עברית',
  themeToDark: 'Dark mode',
  themeToLight: 'Light mode',
  compass: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
};

type Dict = Omit<typeof en, 'compass'> & { compass: string[] };

const he: Dict = {
  appTitle: 'לוח סטודנט',
  passphrase: 'סיסמה',
  unlock: 'פתח',
  unlocking: 'פותח…',
  lock: 'נעל',
  noDataYet: 'אין נתונים עדיין - הפעל פעם אחת את תהליך "Refresh data & deploy".',
  wrongPass: 'סיסמה שגויה או נתונים פגומים.',
  updated: 'עודכן {when}',
  tabOverview: 'סקירה',
  tabAssignments: 'מטלות',
  tabCalendar: 'יומן',
  tabEmails: 'מיילים',
  tabWind: 'רוח',
  nextDeadlines: 'מועדי הגשה קרובים',
  todayCard: 'היום',
  windNext24: 'רוח היום / ב-24 השעות הקרובות',
  windPeak: 'שיא של {n} קשר ב-{time} ({dir}, משבים {g})',
  kiteable: ' - מתאים לקייט!',
  noWind: 'אין נתוני רוח.',
  latestEmails: 'מיילים אחרונים',
  noEmails: 'אין מיילים. (האם ההעברה אוטומטית מוגדרת?)',
  nothingDue: 'אין מטלות להגשה.',
  markedDone: '{n} סומנו כבוצעו (מוסתרים).',
  next: 'הבא',
  overdue: 'באיחור',
  inHours: 'בעוד {n} שע׳',
  inDays: 'בעוד {n} ימים',
  inOneDay: 'בעוד יום',
  colGust: 'משב',
  windWeek: 'תחזית רוח ל-7 הימים הקרובים (שעות היום)',
  windGoodHours: 'רוח טובה {from}–{to}',
  windNone: 'אין רוח מספיקה',
  refreshFailed: '{name}: הרענון האחרון נכשל ({err}). מוצגים נתונים ישנים{from}.',
  from: ' מ-{when}',
  srcMoodle: 'מודל',
  srcOutlook: 'Outlook',
  srcGmail: 'מייל',
  srcWind: 'רוח',
  srcApple: 'יומן Apple',
  addTask: '+ הוסף משימה',
  taskTitle: 'כותרת',
  taskSubject: 'מקצוע',
  taskDue: 'תאריך הגשה',
  save: 'שמור',
  cancel: 'ביטול',
  delete: 'מחק',
  mine: 'שלי',
  other: 'אחר',
  subjectNames: 'שמות מקצועות',
  subjectNamesHint: 'הקלד את השם המלא של כל קורס. נשמר במכשיר הזה בלבד.',
  fullName: 'שם מלא',
  today: 'היום',
  tomorrow: 'מחר',
  noEvents: 'אין אירועים ב-30 הימים הקרובים.',
  nothingThisDay: 'אין דבר ביום הזה.',
  viewMonth: 'חודש',
  viewList: 'רשימה',
  allDay: 'כל היום',
  deadline: 'הגשה',
  appleOff: 'יומן Apple עדיין לא מחובר (הוסף את הסוד APPLE_ICS_URL).',
  feedTitle: 'מועדי הגשה ביומן Apple',
  feedHint: 'הירשם פעם אחת ומועדי ההגשה ממודל יופיעו באפליקציית היומן, עם תזכורת יום לפני.',
  feedSubscribe: 'הירשם',
  feedCopy: 'העתק קישור',
  copied: 'הועתק',
  langToggle: 'English',
  themeToDark: 'מצב כהה',
  themeToLight: 'מצב בהיר',
  compass: ['צפון', 'צפון-מזרח', 'מזרח', 'דרום-מזרח', 'דרום', 'דרום-מערב', 'מערב', 'צפון-מערב'],
};

const dicts: Record<Lang, Dict> = { en, he };
export type Key = Exclude<keyof Dict, 'compass'>;

interface Ctx {
  lang: Lang;
  theme: Theme;
  setLang: (l: Lang) => void;
  setTheme: (t: Theme) => void;
  t: (key: Key, vars?: Record<string, string | number>) => string;
  locale: string;
  compass: (deg: number) => string;
  fmtDateTime: (iso: string) => string;
  fmtTime: (iso: string) => string;
  fmtDay: (day: string) => string;
  dueIn: (iso: string) => { text: string; urgent: boolean };
}

const I18nContext = createContext<Ctx | null>(null);

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside provider');
  return ctx;
}

const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useStored<Lang>('dashboard-lang', 'en');
  const [theme, setTheme] = useStored<Theme>('dashboard-theme', systemDark() ? 'dark' : 'light');

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'he' ? 'rtl' : 'ltr';
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#10181a' : '#174e4a');
  }, [lang, theme]);

  const value = useMemo<Ctx>(() => {
    const locale = lang === 'he' ? 'he-IL' : 'en-GB';
    const dict = dicts[lang];
    const t: Ctx['t'] = (key, vars) => dict[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ''));
    const dateTime = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const day = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
    return {
      lang,
      theme,
      setLang,
      setTheme,
      t,
      locale,
      compass: (deg) => dict.compass[Math.round(deg / 45) % 8],
      fmtDateTime: (iso) => dateTime.format(new Date(iso)),
      fmtTime: (iso) => time.format(new Date(iso)),
      fmtDay: (d) => day.format(new Date(`${d}T12:00:00`)),
      dueIn: (iso) => {
        const h = (new Date(iso).getTime() - Date.now()) / 36e5;
        if (h < 0) return { text: t('overdue'), urgent: true };
        if (h < 24) return { text: t('inHours', { n: Math.max(1, Math.round(h)) }), urgent: true };
        const days = Math.round(h / 24);
        return { text: days === 1 ? t('inOneDay') : t('inDays', { n: days }), urgent: false };
      },
    };
  }, [lang, theme, setLang, setTheme]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
