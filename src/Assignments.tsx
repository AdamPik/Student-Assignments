import { useState, type CSSProperties, type FormEvent } from 'react';
import { useI18n } from './i18n';
import type { Assignment } from './types';

export type Names = Record<string, string>;
export type Hues = Record<string, number>;

export const codeOf = (a: Assignment) => a.course.trim();
export const nameOf = (a: Assignment, names: Names) => names[codeOf(a)] || a.courseName || codeOf(a);

// Golden-angle hues over the sorted course list give each subject a clearly different colour.
export function courseHues(items: Assignment[]): Hues {
  const codes = [...new Set(items.map(codeOf))].sort();
  return Object.fromEntries(codes.map((c, i) => [c, Math.round((i * 137.5) % 360)]));
}
export const hueStyle = (h: number | undefined): CSSProperties => ({ '--h': h ?? 200 }) as CSSProperties;

interface ListProps {
  items: Assignment[];
  done: Record<string, boolean>;
  toggle: (id: string) => void;
  names: Names;
  hues: Hues;
  onDelete: (id: string) => void;
}

function DueLabel({ iso }: { iso: string }) {
  const { fmtDateTime, dueIn } = useI18n();
  const rel = dueIn(iso);
  return (
    <>
      {fmtDateTime(iso)} · <span className={rel.urgent ? 'err' : ''}>{rel.text}</span>
    </>
  );
}

function TaskRow({ a, done, toggle, onDelete, chip, names, hues }: Omit<ListProps, 'items'> & { a: Assignment; chip: boolean }) {
  const { t } = useI18n();
  return (
    <li className={chip ? 'hue tagged' : ''} style={chip ? hueStyle(hues[codeOf(a)]) : undefined}>
      <input type="checkbox" checked={!!done[a.id]} onChange={() => toggle(a.id)} aria-label="done" />
      <div className="grow">
        <a href={a.url || undefined} target="_blank" rel="noreferrer" dir="auto">
          {a.title}
        </a>
        <div className="muted">
          {chip && (nameOf(a, names) || a.custom) && (
            <>
              <span className="chip" dir="auto">
                {nameOf(a, names) || t('other')}
              </span>{' '}
            </>
          )}
          <DueLabel iso={a.due} />
          {a.custom && <span className="chip mine">{t('mine')}</span>}
        </div>
      </div>
      {a.custom && (
        <button className="icon" onClick={() => onDelete(a.id)} aria-label={t('delete')} title={t('delete')}>
          ✕
        </button>
      )}
    </li>
  );
}

export function AssignmentGroups(props: ListProps) {
  const { t } = useI18n();
  const { items, names, hues } = props;
  if (!items.length) return <p className="card muted">{t('nothingDue')}</p>;

  const groups = new Map<string, Assignment[]>();
  for (const a of items) groups.set(codeOf(a), [...(groups.get(codeOf(a)) ?? []), a]);
  // Subjects with the nearest deadline first (items arrive sorted by due date).
  const ordered = [...groups.entries()].sort((a, b) => a[1][0].due.localeCompare(b[1][0].due));

  return (
    <>
      {ordered.map(([code, list]) => {
        const name = nameOf(list[0], names);
        return (
          <details key={code} className="course hue" style={hueStyle(hues[code])}>
            <summary>
              <span className="course-name" dir="auto">
                {name || t('other')}
              </span>
              {name && code && name !== code && <span className="code">{code}</span>}
              <span className="badge">{list.length}</span>
              <span className="muted">
                {t('next')}: <DueLabel iso={list[0].due} />
              </span>
            </summary>
            <ul className="list">
              {list.map((a) => (
                <TaskRow key={a.id} a={a} {...props} chip={false} />
              ))}
            </ul>
          </details>
        );
      })}
    </>
  );
}

export function AssignmentList(props: ListProps) {
  const { t } = useI18n();
  if (!props.items.length) return <p className="muted">{t('nothingDue')}</p>;
  return (
    <ul className="list">
      {props.items.map((a) => (
        <TaskRow key={a.id} a={a} {...props} chip />
      ))}
    </ul>
  );
}

const localInput = (d: Date) => d.toLocaleString('sv-SE').replace(' ', 'T').slice(0, 16); // YYYY-MM-DDTHH:mm in device time

export function AddTaskForm({ all, names, onAdd, onCancel }: { all: Assignment[]; names: Names; onAdd: (a: Assignment) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(23, 59, 0, 0);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [due, setDue] = useState(localInput(tomorrow));

  const subjects = [...new Map(all.filter((a) => codeOf(a)).map((a) => [codeOf(a), nameOf(a, names)])).entries()];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = subject.trim();
    // Typing a known course name or code attaches the task to that course.
    const match = subjects.find(([code, name]) => [code, name].some((s) => s.toLowerCase() === typed.toLowerCase()));
    onAdd({
      id: `custom:${crypto.randomUUID()}`,
      title: title.trim(),
      course: match ? match[0] : typed,
      due: new Date(due).toISOString(),
      url: '',
      description: '',
      custom: true,
    });
  };

  return (
    <form className="card form" onSubmit={submit}>
      <label>
        {t('taskTitle')}
        <input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus dir="auto" />
      </label>
      <label>
        {t('taskSubject')}
        <input value={subject} onChange={(e) => setSubject(e.target.value)} list="subjects" dir="auto" />
        <datalist id="subjects">
          {subjects.map(([code, name]) => (
            <option key={code} value={name} label={code} />
          ))}
        </datalist>
      </label>
      <label>
        {t('taskDue')}
        <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} required />
      </label>
      <div className="row">
        <button className="primary" disabled={!title.trim() || !due}>
          {t('save')}
        </button>
        <button type="button" onClick={onCancel}>
          {t('cancel')}
        </button>
      </div>
    </form>
  );
}

export function SubjectNames({ all, names, setNames }: { all: Assignment[]; names: Names; setNames: (n: Names) => void }) {
  const { t } = useI18n();
  const courses = [...new Map(all.filter((a) => codeOf(a)).map((a) => [codeOf(a), a.courseName ?? ''])).entries()].sort();
  if (!courses.length) return null;
  return (
    <details className="card">
      <summary>{t('subjectNames')}</summary>
      <p className="muted">{t('subjectNamesHint')}</p>
      {courses.map(([code, serverName]) => (
        <label key={code} className="name-row">
          <span className="code">{code}</span>
          <input
            value={names[code] ?? serverName}
            placeholder={t('fullName')}
            dir="auto"
            onChange={(e) => setNames({ ...names, [code]: e.target.value })}
          />
        </label>
      ))}
    </details>
  );
}
