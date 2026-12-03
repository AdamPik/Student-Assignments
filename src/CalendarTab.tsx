import { useMemo, useState } from 'react';
import { codeOf, hueStyle, nameOf, type Hues, type Names } from './Assignments';
import { useI18n } from './i18n';
import { useStored } from './storage';
import type { Assignment, CalEvent, Data } from './types';

interface Entry {
  key: string;
  day: string;
  sort: number;
  kind: 'event' | 'deadline';
  title: string;
  time: string;
  place?: string;
  a?: Assignment;
}

const dayKey = (d: Date) => d.toLocaleDateString('sv-SE'); // YYYY-MM-DD in device time

export type Agenda = Map<string, Entry[]>;

// All days that have something, sorted; views decide which range to show.
export function useAgenda(events: CalEvent[], deadlines: Assignment[]): Agenda {
  const { fmtTime, t } = useI18n();
  return useMemo(() => {
    const out: Entry[] = [];

    for (const e of events) {
      if (e.allDay) {
        // end is exclusive; multi-day events appear on each day (max 14)
        const d = new Date(`${e.start}T00:00:00`);
        const end = new Date(`${e.end}T00:00:00`);
        for (let i = 0; d < end && i < 14; i++, d.setDate(d.getDate() + 1)) {
          out.push({ key: `${e.id}#${i}`, day: dayKey(d), sort: -1, kind: 'event', title: e.title, time: t('allDay'), place: e.location });
        }
      } else {
        const s = new Date(e.start);
        out.push({
          key: e.id,
          day: dayKey(s),
          sort: s.getTime(),
          kind: 'event',
          title: e.title,
          time: e.end !== e.start ? `${fmtTime(e.start)}–${fmtTime(e.end)}` : fmtTime(e.start),
          place: e.location,
        });
      }
    }
    for (const a of deadlines) {
      out.push({ key: a.id, day: dayKey(new Date(a.due)), sort: new Date(a.due).getTime(), kind: 'deadline', title: a.title, time: fmtTime(a.due), a });
    }

    const byDay = new Map<string, Entry[]>();
    for (const e of out.sort((x, y) => x.day.localeCompare(y.day) || x.sort - y.sort)) {
      byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    }
    return byDay;
  }, [events, deadlines, fmtTime, t]);
}

function EntryRow({ e, names, hues }: { e: Entry; names: Names; hues: Hues }) {
  const { t } = useI18n();
  const style = e.a ? hueStyle(hues[codeOf(e.a)]) : undefined;
  return (
    <li className={`agenda-row hue ${e.kind}`} style={style}>
      <span className="time" dir="ltr">
        {e.time}
      </span>
      <div className="grow">
        <span dir="auto">{e.title}</span>
        <div className="muted">
          {e.kind === 'deadline' && (
            <>
              <span className="chip">{t('deadline')}</span> {e.a && nameOf(e.a, names)}
            </>
          )}
          {e.place}
        </div>
      </div>
    </li>
  );
}

export function TodayCard({ agenda, names, hues }: { agenda: Map<string, Entry[]>; names: Names; hues: Hues }) {
  const { t } = useI18n();
  const today = agenda.get(dayKey(new Date())) ?? [];
  if (!today.length) return null;
  return (
    <section className="card">
      <h2>{t('todayCard')}</h2>
      <ul className="list">
        {today.slice(0, 6).map((e) => (
          <EntryRow key={e.key} e={e} names={names} hues={hues} />
        ))}
      </ul>
    </section>
  );
}

function FeedCard({ path }: { path: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const url = new URL(path, document.baseURI);
  const webcal = url.href.replace(/^https?:/, 'webcal:');
  return (
    <section className="card">
      <h2>{t('feedTitle')}</h2>
      <p className="muted">{t('feedHint')}</p>
      <div className="row">
        <a className="button primary" href={webcal}>
          {t('feedSubscribe')}
        </a>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(url.href).then(() => setCopied(true));
          }}
        >
          {copied ? t('copied') : t('feedCopy')}
        </button>
      </div>
    </section>
  );
}

interface ViewProps {
  agenda: Agenda;
  names: Names;
  hues: Hues;
}

function ListView({ agenda, names, hues }: ViewProps) {
  const { t, fmtDay } = useI18n();
  const todayKey = dayKey(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = dayKey(tomorrow);
  const last = new Date();
  last.setDate(last.getDate() + 30);
  const lastKey = dayKey(last);
  const days = [...agenda.entries()].filter(([day]) => day >= todayKey && day <= lastKey);

  return (
    <>
      {days.length === 0 && <p className="card muted">{t('noEvents')}</p>}
      {days.map(([day, entries]) => (
        <section key={day} className="card">
          <h2>
            {day === todayKey ? `${t('today')} · ` : day === tomorrowKey ? `${t('tomorrow')} · ` : ''}
            {fmtDay(day)}
          </h2>
          <ul className="list">
            {entries.map((e) => (
              <EntryRow key={e.key} e={e} names={names} hues={hues} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function MonthView({ agenda, names, hues }: ViewProps) {
  const { t, locale, fmtDay } = useI18n();
  const todayKey = dayKey(new Date());
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = useState(todayKey);

  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  const goToday = () => {
    const d = new Date();
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelected(todayKey);
  };

  const title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(month);
  // Weeks start on Sunday (Israel); 1 Jan 2023 was a Sunday.
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2023, 0, 1 + i)));
  const offset = month.getDay();
  const dim = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((offset + dim) / 7) * 7;
  const days = Array.from({ length: cells }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + i));
  const selectedEntries = agenda.get(selected) ?? [];
  const entryStyle = (e: Entry) => (e.a ? hueStyle(hues[codeOf(e.a)]) : undefined);

  return (
    <>
      <section className="card month">
        <div className="month-head">
          <button className="pill" onClick={() => shift(-1)} aria-label="previous month">
            ‹
          </button>
          <h2>{title}</h2>
          <button className="pill" onClick={() => shift(1)} aria-label="next month">
            ›
          </button>
          <button className="pill" onClick={goToday}>
            {t('today')}
          </button>
        </div>
        <div className="grid7 weekdays">
          {weekdays.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="grid7">
          {days.map((d) => {
            const key = dayKey(d);
            const items = agenda.get(key) ?? [];
            const cls = ['cell', d.getMonth() !== month.getMonth() && 'dim', key === todayKey && 'today', key === selected && 'sel'].filter(Boolean).join(' ');
            return (
              <button key={key} className={cls} onClick={() => setSelected(key)}>
                <span className="num">{d.getDate()}</span>
                <span className="mpills">
                  {items.slice(0, 3).map((e) => (
                    <span key={e.key} className={`mpill hue ${e.kind}`} style={entryStyle(e)} dir="auto">
                      {e.title}
                    </span>
                  ))}
                  {items.length > 3 && <span className="more">+{items.length - 3}</span>}
                </span>
                <span className="dots">
                  {items.slice(0, 4).map((e) => (
                    <i key={e.key} className={`dot hue ${e.kind}`} style={entryStyle(e)} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2>{fmtDay(selected)}</h2>
        {selectedEntries.length ? (
          <ul className="list">
            {selectedEntries.map((e) => (
              <EntryRow key={e.key} e={e} names={names} hues={hues} />
            ))}
          </ul>
        ) : (
          <p className="muted">{t('nothingThisDay')}</p>
        )}
      </section>
    </>
  );
}

export function CalendarTab({ data, agenda, names, hues }: { data: Data } & ViewProps) {
  const { t } = useI18n();
  const [view, setView] = useStored<'month' | 'list'>('dashboard-calview', 'month');

  return (
    <>
      <div className="row view-switch">
        <button className={`pill ${view === 'month' ? 'active' : ''}`} onClick={() => setView('month')}>
          {t('viewMonth')}
        </button>
        <button className={`pill ${view === 'list' ? 'active' : ''}`} onClick={() => setView('list')}>
          {t('viewList')}
        </button>
      </div>
      {!data.status.apple?.configured && <p className="warn">{t('appleOff')}</p>}
      {view === 'month' ? <MonthView agenda={agenda} names={names} hues={hues} /> : <ListView agenda={agenda} names={names} hues={hues} />}
      {data.feed && <FeedCard path={data.feed.path} />}
    </>
  );
}
