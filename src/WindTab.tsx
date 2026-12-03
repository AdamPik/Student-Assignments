import { useMemo } from 'react';
import { useI18n } from './i18n';
import type { WindHour } from './types';

export const KITE_KNOTS = 14;
const BAR_MAX = 30; // knots at which the bar is full

interface DaySummary {
  day: string;
  peak: WindHour;
  gust: number;
  from?: string;
  to?: string;
}

// One summary per day, using daytime hours only (08:00-19:59, Haifa time).
function summarize(hours: WindHour[]): DaySummary[] {
  const byDay = new Map<string, WindHour[]>();
  for (const w of hours) {
    const h = +w.time.slice(11, 13);
    if (h >= 8 && h <= 19) byDay.set(w.time.slice(0, 10), [...(byDay.get(w.time.slice(0, 10)) ?? []), w]);
  }
  return [...byDay.entries()].slice(0, 7).map(([day, hs]) => {
    const kite = hs.filter((w) => Math.round(w.speed) >= KITE_KNOTS);
    return {
      day,
      peak: hs.reduce((b, w) => (w.speed > b.speed ? w : b)),
      gust: Math.max(...hs.map((w) => w.gust)),
      from: kite[0]?.time.slice(11),
      to: kite.at(-1)?.time.slice(11),
    };
  });
}

export function WindTab({ hours }: { hours: WindHour[] }) {
  const { t, compass, fmtDay } = useI18n();
  const days = useMemo(() => summarize(hours), [hours]);
  const todayKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });

  if (!days.length) return <p className="card muted">{t('noWind')}</p>;
  return (
    <section className="card">
      <h2>{t('windWeek')}</h2>
      <ul className="list wind-list">
        {days.map((d) => {
          const good = Math.round(d.peak.speed) >= KITE_KNOTS;
          return (
            <li key={d.day} className={good ? 'windy' : ''}>
              <div className="grow">
                <div className="wind-day">
                  {d.day === todayKey ? `${t('today')} · ` : ''}
                  {fmtDay(d.day)}
                </div>
                <div className="track" aria-hidden>
                  <div className="fill" style={{ width: `${Math.min(100, (d.peak.speed / BAR_MAX) * 100)}%` }} />
                  <div className="mark" style={{ insetInlineStart: `${(KITE_KNOTS / BAR_MAX) * 100}%` }} />
                </div>
                <div className="muted">
                  {good && d.from ? t('windGoodHours', { from: d.from, to: d.to ?? '' }) : t('windNone')} · {t('colGust')} {Math.round(d.gust)} · {compass(d.peak.dir)}
                </div>
              </div>
              <strong className={good ? 'good' : ''}>{Math.round(d.peak.speed)} kn</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
