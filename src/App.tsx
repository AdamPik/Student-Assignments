import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { decrypt, type Envelope } from './crypto';

interface Assignment {
  id: string;
  title: string;
  course: string;
  due: string;
  url: string;
  description: string;
}
interface Email {
  id: string;
  subject: string;
  from: string;
  received: string;
  preview: string;
  unread: boolean;
  url: string;
}
interface WindHour {
  time: string;
  speed: number;
  gust: number;
  dir: number;
}
interface SourceStatus {
  configured: boolean;
  ok?: boolean;
  at?: string;
  error?: string;
}
interface Data {
  updatedAt: string;
  assignments: Assignment[];
  emails: Email[];
  wind: WindHour[];
  status: Record<'moodle' | 'outlook' | 'wind', SourceStatus>;
}

type Tab = 'overview' | 'assignments' | 'emails' | 'wind';
const KITE_KNOTS = 14;
const PASS_KEY = 'dashboard-pass';
const DONE_KEY = 'dashboard-done';

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
const compass = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
const dueIn = (iso: string) => {
  const h = (new Date(iso).getTime() - Date.now()) / 36e5;
  if (h < 0) return 'overdue';
  if (h < 24) return `in ${Math.max(1, Math.round(h))}h`;
  return `in ${Math.round(h / 24)}d`;
};

const NO_COURSE = 'Other';
const courseOf = (a: Assignment) => a.course.trim() || NO_COURSE;

// Golden-angle hues over the sorted course list give each subject a clearly different, stable colour.
type Colors = Record<string, CSSProperties>;
function courseColors(items: Assignment[]): Colors {
  const names = [...new Set(items.map(courseOf))].sort();
  return Object.fromEntries(
    names.map((n, i) => {
      const hue = Math.round((i * 137.5) % 360);
      return [n, { '--c': `hsl(${hue} 65% 40%)`, '--bg': `hsl(${hue} 80% 95%)` } as CSSProperties];
    }),
  );
}

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const unlock = useCallback(async (pass: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}data.enc.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error('No data yet - run the "Refresh data & deploy" workflow once.');
      const env = (await res.json()) as Envelope;
      setData(await decrypt<Data>(env, pass));
      localStorage.setItem(PASS_KEY, pass);
    } catch (e) {
      const msg = e instanceof Error && e.message.startsWith('No data') ? e.message : 'Wrong passphrase or corrupted data.';
      setError(msg);
      localStorage.removeItem(PASS_KEY);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(PASS_KEY);
    if (saved) void unlock(saved);
  }, [unlock]);

  if (!data) return <Gate onSubmit={unlock} busy={busy} error={error} />;
  return <Dashboard data={data} onLock={() => (localStorage.removeItem(PASS_KEY), setData(null))} />;
}

function Gate({ onSubmit, busy, error }: { onSubmit: (p: string) => void; busy: boolean; error: string }) {
  const [pass, setPass] = useState('');
  return (
    <form
      className="gate"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(pass);
      }}
    >
      <h1>Student Dashboard</h1>
      <input type="password" placeholder="Passphrase" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
      <button disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
      {error && <p className="err">{error}</p>}
    </form>
  );
}

function Dashboard({ data, onLock }: { data: Data; onLock: () => void }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [done, setDone] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem(DONE_KEY) ?? '{}'));

  const toggle = (id: string) =>
    setDone((d) => {
      const n = { ...d, [id]: !d[id] };
      localStorage.setItem(DONE_KEY, JSON.stringify(n));
      return n;
    });

  const upcoming = useMemo(
    () => data.assignments.filter((a) => !done[a.id] && new Date(a.due).getTime() > Date.now() - 864e5).sort((x, y) => x.due.localeCompare(y.due)),
    [data, done],
  );
  const colors = useMemo(() => courseColors(data.assignments), [data.assignments]);
  const unread = data.emails.filter((m) => m.unread).length;
  const upcomingWind = useMemo(() => {
    // Forecast times are Haifa local, so compare against Haifa local "now".
    const local = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T').slice(0, 13);
    return data.wind.filter((w) => w.time.slice(0, 13) >= local);
  }, [data]);
  const bestWind = upcomingWind.slice(0, 24).reduce<WindHour | null>((b, w) => (!b || w.speed > b.speed ? w : b), null);

  const tabs: [Tab, string][] = [
    ['overview', 'Overview'],
    ['assignments', `Assignments (${upcoming.length})`],
    ['emails', `Emails${unread ? ` (${unread})` : ''}`],
    ['wind', 'Wind'],
  ];

  return (
    <div className="app">
      <header>
        <h1>Student Dashboard</h1>
        <span className="muted">Updated {fmtDate(data.updatedAt)}</span>
        <button className="link" onClick={onLock}>
          Lock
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
          <section className="card">
            <h2>Next deadlines</h2>
            <AssignmentList items={upcoming.slice(0, 5)} done={done} toggle={toggle}             colors={colors} />
          </section>
          <section className="card">
            <h2>Wind today / next 24h</h2>
            {bestWind ? (
              <p>
                <strong className={bestWind.speed >= KITE_KNOTS ? 'good' : ''}>{Math.round(bestWind.speed)} kn</strong> peak at{' '}
                {bestWind.time.slice(11)} ({compass(bestWind.dir)}, gusts {Math.round(bestWind.gust)})
                {bestWind.speed >= KITE_KNOTS ? ' - kiteable!' : ''}
              </p>
            ) : (
              <p className="muted">No wind data.</p>
            )}
          </section>
          <section className="card">
            <h2>Latest emails</h2>
            <EmailList items={data.emails.slice(0, 4)} />
          </section>
        </div>
      )}
      {tab === 'assignments' && (
        <section>
          <AssignmentGroups items={upcoming} done={done} toggle={toggle} colors={colors} />
          {data.assignments.some((a) => done[a.id]) && <p className="muted">{Object.values(done).filter(Boolean).length} marked done (hidden).</p>}
        </section>
      )}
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
                <th>Time</th>
                <th>Wind</th>
                <th>Gust</th>
                <th>Dir</th>
              </tr>
            </thead>
            <tbody>
              {upcomingWind.map((w) => (
                <tr key={w.time} className={w.speed >= KITE_KNOTS ? 'kite' : ''}>
                  <td>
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

function SourceWarnings({ status }: { status: Data['status'] }) {
  const items = (Object.entries(status) as [string, SourceStatus][]).filter(([, s]) => s.configured && s.ok === false);
  if (!items.length) return null;
  return (
    <div className="warn">
      {items.map(([name, s]) => (
        <div key={name}>
          {name}: last refresh failed ({s.error}). Showing older data{s.at ? ` from ${fmtDate(s.at)}` : ''}.
        </div>
      ))}
    </div>
  );
}

interface ListProps {
  items: Assignment[];
  done: Record<string, boolean>;
  toggle: (id: string) => void;
  colors: Colors;
}

function DueLabel({ iso }: { iso: string }) {
  const rel = dueIn(iso);
  return (
    <>
      {fmtDate(iso)} · <span className={rel === 'overdue' || rel.endsWith('h') ? 'err' : ''}>{rel}</span>
    </>
  );
}

function AssignmentGroups({ items, done, toggle, colors }: ListProps) {
  if (!items.length) return <p className="card muted">Nothing due. (Is MOODLE_ICS_URL configured?)</p>;
  const groups = new Map<string, Assignment[]>();
  for (const a of items) groups.set(courseOf(a), [...(groups.get(courseOf(a)) ?? []), a]);
  // Subjects with the nearest deadline first (items arrive sorted by due date).
  const ordered = [...groups.entries()].sort((a, b) => a[1][0].due.localeCompare(b[1][0].due));
  return (
    <>
      {ordered.map(([course, list]) => (
        <details key={course} className="course" style={colors[course]}>
          <summary>
            <span className="course-name">{course}</span>
            <span className="badge">{list.length}</span>
            <span className="muted">
              next: <DueLabel iso={list[0].due} />
            </span>
          </summary>
          <ul className="list">
            {list.map((a) => (
              <li key={a.id}>
                <input type="checkbox" checked={!!done[a.id]} onChange={() => toggle(a.id)} aria-label="Mark done" />
                <div>
                  <a href={a.url || undefined} target="_blank" rel="noreferrer">
                    {a.title}
                  </a>
                  <div className="muted">
                    <DueLabel iso={a.due} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}

function AssignmentList({ items, done, toggle, colors }: ListProps) {
  if (!items.length) return <p className="muted">Nothing due. (Is MOODLE_ICS_URL configured?)</p>;
  return (
    <ul className="list">
      {items.map((a) => (
        <li key={a.id} className="tagged" style={colors[courseOf(a)]}>
          <input type="checkbox" checked={!!done[a.id]} onChange={() => toggle(a.id)} aria-label="Mark done" />
          <div>
            <a href={a.url || undefined} target="_blank" rel="noreferrer">
              {a.title}
            </a>
            <div className="muted">
              <span className="chip">{courseOf(a)}</span> <DueLabel iso={a.due} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function EmailList({ items }: { items: Email[] }) {
  if (!items.length) return <p className="muted">No emails. (Is Outlook configured?)</p>;
  return (
    <ul className="list">
      {items.map((m) => (
        <li key={m.id}>
          <div>
            <a href={m.url} target="_blank" rel="noreferrer" style={{ fontWeight: m.unread ? 700 : 400 }}>
              {m.subject}
            </a>
            <div className="muted">
              {m.from} · {fmtDate(m.received)}
            </div>
            <div className="muted">{m.preview}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}
