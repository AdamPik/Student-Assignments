import { useCallback, useEffect, useMemo, useState } from 'react';
import { AddTaskForm, AssignmentGroups, AssignmentList, courseHues, SubjectNames, type Names } from './Assignments';
import { CalendarTab, TodayCard, useAgenda } from './CalendarTab';
import { decrypt, type Envelope } from './crypto';
import { I18nProvider, useI18n, type Key } from './i18n';
import { useStored } from './storage';
import type { Assignment, Data, Email, SourceStatus, WindHour } from './types';

type Tab = 'overview' | 'assignments' | 'calendar' | 'emails' | 'wind';
const KITE_KNOTS = 14;
const PASS_KEY = 'dashboard-pass';

export default function App() {
  return (
    <I18nProvider>
      <Root />
    </I18nProvider>
  );
}

function Root() {
  const { t } = useI18n();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const unlock = useCallback(
    async (pass: string) => {
      setBusy(true);
      setError('');
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}data.enc.json`, { cache: 'no-store' });
        if (!res.ok) throw new Error('nodata');
        setData(await decrypt<Data>((await res.json()) as Envelope, pass));
        localStorage.setItem(PASS_KEY, pass);
      } catch (e) {
        setError(e instanceof Error && e.message === 'nodata' ? t('noDataYet') : t('wrongPass'));
        localStorage.removeItem(PASS_KEY);
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  useEffect(() => {
    const saved = localStorage.getItem(PASS_KEY);
    if (saved) void unlock(saved);
    // only on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) return <Gate onSubmit={unlock} busy={busy} error={error} />;
  return (
    <Dashboard
      data={data}
      onLock={() => {
        localStorage.removeItem(PASS_KEY);
        setData(null);
      }}
    />
  );
}

function Toggles() {
  const { t, lang, setLang, theme, setTheme } = useI18n();
  return (
    <div className="toggles">
      <button className="pill" onClick={() => setLang(lang === 'en' ? 'he' : 'en')}>
        {t('langToggle')}
      </button>
      <button
        className="pill"
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        aria-label={theme === 'dark' ? t('themeToLight') : t('themeToDark')}
        title={theme === 'dark' ? t('themeToLight') : t('themeToDark')}
      >
        {theme === 'dark' ? '☀️' : '🌙'}
      </button>
    </div>
  );
}

function Gate({ onSubmit, busy, error }: { onSubmit: (p: string) => void; busy: boolean; error: string }) {
  const { t } = useI18n();
  const [pass, setPass] = useState('');
  return (
    <form
      className="gate"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(pass);
      }}
    >
      <Toggles />
      <h1>{t('appTitle')}</h1>
      <input type="password" placeholder={t('passphrase')} value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
      <button className="primary" disabled={busy || !pass}>
        {busy ? t('unlocking') : t('unlock')}
      </button>
      {error && <p className="err">{error}</p>}
    </form>
  );
}

function Dashboard({ data, onLock }: { data: Data; onLock: () => void }) {
  const { t, fmtDateTime, compass } = useI18n();
  const [tab, setTab] = useState<Tab>('overview');
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useStored<Record<string, boolean>>('dashboard-done', {});
  const [custom, setCustom] = useStored<Assignment[]>('dashboard-custom', []);
  const [names, setNames] = useStored<Names>('dashboard-course-names', {});

  const toggle = (id: string) => setDone((d) => ({ ...d, [id]: !d[id] }));
  const remove = (id: string) => setCustom((c) => c.filter((a) => a.id !== id));

  const all = useMemo(() => [...data.assignments, ...custom], [data.assignments, custom]);
  const hues = useMemo(() => courseHues(all), [all]);
  const upcoming = useMemo(
    () => all.filter((a) => !done[a.id] && new Date(a.due).getTime() > Date.now() - 864e5).sort((x, y) => x.due.localeCompare(y.due)),
    [all, done],
  );
  const agenda = useAgenda(data.events ?? [], upcoming);
  const unread = data.emails.filter((m) => m.unread).length;

  const upcomingWind = useMemo(() => {
    // Forecast times are Haifa local, so compare against Haifa local "now".
    const local = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T').slice(0, 13);
    return data.wind.filter((w) => w.time.slice(0, 13) >= local);
  }, [data]);
  const bestWind = upcomingWind.slice(0, 24).reduce<WindHour | null>((b, w) => (!b || w.speed > b.speed ? w : b), null);

  const list = { done, toggle, names, hues, onDelete: remove };
  const doneCount = all.filter((a) => done[a.id]).length;
  const tabs: [Tab, string][] = [
    ['overview', t('tabOverview')],
    ['assignments', `${t('tabAssignments')} (${upcoming.length})`],
    ['calendar', t('tabCalendar')],
    ['emails', `${t('tabEmails')}${unread ? ` (${unread})` : ''}`],
    ['wind', t('tabWind')],
  ];

  return (
    <div className="app">
      <header>
        <h1>{t('appTitle')}</h1>
        <span className="muted">{t('updated', { when: fmtDateTime(data.updatedAt) })}</span>
        <Toggles />
        <button className="link" onClick={onLock}>
          {t('lock')}
        </button>
      </header>
      <nav>
        {tabs.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <SourceWarnings status={data.status} />

      {tab === 'overview' && (
        <div className="grid">
          <TodayCard agenda={agenda} names={names} hues={hues} />
          <section className="card">
            <h2>{t('nextDeadlines')}</h2>
            <AssignmentList items={upcoming.slice(0, 5)} {...list} />
          </section>
          <section className="card">
            <h2>{t('windNext24')}</h2>
            {bestWind ? (
              <p>
                <strong className={bestWind.speed >= KITE_KNOTS ? 'good' : ''}>
                  {t('windPeak', { n: Math.round(bestWind.speed), time: bestWind.time.slice(11), dir: compass(bestWind.dir), g: Math.round(bestWind.gust) })}
                </strong>
                {bestWind.speed >= KITE_KNOTS ? t('kiteable') : ''}
              </p>
            ) : (
              <p className="muted">{t('noWind')}</p>
            )}
          </section>
          <section className="card">
            <h2>{t('latestEmails')}</h2>
            <EmailList items={data.emails.slice(0, 4)} />
          </section>
        </div>
      )}

      {tab === 'assignments' && (
        <section>
          {adding ? (
            <AddTaskForm
              all={all}
              names={names}
              onCancel={() => setAdding(false)}
              onAdd={(a) => {
                setCustom((c) => [...c, a]);
                setAdding(false);
              }}
            />
          ) : (
            <button className="primary add" onClick={() => setAdding(true)}>
              {t('addTask')}
            </button>
          )}
          <AssignmentGroups items={upcoming} {...list} />
          {doneCount > 0 && <p className="muted">{t('markedDone', { n: doneCount })}</p>}
          <SubjectNames all={all} names={names} setNames={setNames} />
        </section>
      )}

      {tab === 'calendar' && <CalendarTab data={data} agenda={agenda} names={names} hues={hues} />}

      {tab === 'emails' && (
        <section className="card">
          <EmailList items={data.emails} />
        </section>
      )}

      {tab === 'wind' && (
        <section className="card">
          <table>
            <thead>
              <tr>
                <th>{t('colTime')}</th>
                <th>{t('colWind')}</th>
                <th>{t('colGust')}</th>
                <th>{t('colDir')}</th>
              </tr>
            </thead>
            <tbody>
              {upcomingWind.map((w) => (
                <tr key={w.time} className={w.speed >= KITE_KNOTS ? 'kite' : ''}>
                  <td dir="ltr">
                    {w.time.slice(5, 10)} {w.time.slice(11)}
                  </td>
                  <td>{Math.round(w.speed)} kn</td>
                  <td>{Math.round(w.gust)}</td>
                  <td>{compass(w.dir)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<string, Key> = { moodle: 'srcMoodle', outlook: 'srcOutlook', gmail: 'srcGmail', wind: 'srcWind', apple: 'srcApple' };

function SourceWarnings({ status }: { status: Data['status'] }) {
  const { t, fmtDateTime } = useI18n();
  const items = (Object.entries(status) as [string, SourceStatus][]).filter(([, s]) => s.configured && s.ok === false);
  if (!items.length) return null;
  return (
    <div className="warn">
      {items.map(([name, s]) => (
        <div key={name}>
          {t('refreshFailed', {
            name: SOURCE_LABEL[name] ? t(SOURCE_LABEL[name]) : name,
            err: s.error ?? '',
            from: s.at ? t('from', { when: fmtDateTime(s.at) }) : '',
          })}
        </div>
      ))}
    </div>
  );
}

function EmailList({ items }: { items: Email[] }) {
  const { t, fmtDateTime } = useI18n();
  if (!items.length) return <p className="muted">{t('noEmails')}</p>;
  return (
    <ul className="list">
      {items.map((m) => (
        <li key={m.id}>
          <div>
            <a href={m.url} target="_blank" rel="noreferrer" dir="auto" style={{ fontWeight: m.unread ? 700 : 400 }}>
              {m.subject}
            </a>
            <div className="muted" dir="auto">
              {m.from} · {fmtDateTime(m.received)}
            </div>
            <div className="muted" dir="auto">
              {m.preview}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
