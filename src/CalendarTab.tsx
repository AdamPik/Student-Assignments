import { useMemo, useState } from 'react';
import { codeOf, hueStyle, nameOf, type Hues, type Names } from './Assignments';
import { useI18n } from './i18n';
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

export function useAgenda(events: CalEvent[], deadlines: Assignment[], days = 30): Map<string, Entry[]> {
  const { fmtTime, t } = useI18n();
  return useMemo(() => {
    const todayKey = dayKey(new Date());
    const last = new Date();
    last.setDate(last.getDate() + days);
    const lastKey = dayKey(last);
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
    for (const e of out.filter((x) => x.day >= todayKey && x.day <= lastKey).sort((x, y) => x.day.localeCompare(y.day) || x.sort - y.sort)) {
      byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    }
    return byDay;
  }, [events, deadlines, days, fmtTime, t]);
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

export function CalendarTab({ data, agenda, names, hues }: { data: Data; agenda: Map<string, Entry[]>; names: Names; hues: Hues }) {
  const { t, fmtDay } = useI18n();
  const todayKey = dayKey(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = dayKey(tomorrow);

  return (
    <>
      {data.feed && <FeedCard path={data.feed.path} />}
      {!data.status.apple?.configured && <p className="warn">{t('appleOff')}</p>}
      {agenda.size === 0 && <p className="card muted">{t('noEvents')}</p>}
      {[...agenda.entries()].map(([day, entries]) => (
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
