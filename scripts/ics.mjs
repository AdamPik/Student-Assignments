// Minimal iCalendar (RFC 5545) support: parsing, recurrence expansion and a deadlines feed generator.
const DEFAULT_TZ = 'Asia/Jerusalem';
const DAY = 864e5;
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

const unescapeText = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

export function parseIcs(text) {
  const events = [];
  let cur = null;
  let inAlarm = false;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT') {
      if (cur) events.push(cur);
      cur = null;
    } else if (!cur) continue;
    else if (line === 'BEGIN:VALARM') inAlarm = true;
    else if (line === 'END:VALARM') inAlarm = false;
    else if (!inAlarm) {
      const i = line.indexOf(':');
      if (i < 1) continue;
      const [name, ...ps] = line.slice(0, i).split(';');
      const params = {};
      for (const p of ps) {
        const j = p.indexOf('=');
        if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, '');
      }
      (cur[name.toUpperCase()] ??= []).push({ value: unescapeText(line.slice(i + 1)), params });
    }
  }
  return events;
}

export const val = (e, name) => e[name]?.[0]?.value;

function parseDt(prop) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(prop.value.trim());
  if (!m) return null;
  return {
    allDay: prop.params.VALUE === 'DATE' || m[4] === undefined,
    naive: Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)),
    utc: m[7] === 'Z',
    tz: prop.params.TZID,
  };
}

const formatters = new Map();
function offsetAt(utcMs, tz) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(tz, f);
  }
  const parts = f.formatToParts(new Date(utcMs));
  const g = (t) => +parts.find((p) => p.type === t).value;
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(utcMs / 1000) * 1000;
}

// Wall-clock time (as "naive" UTC ms) in a zone -> real instant. Two passes handle DST edges.
function zonedToUtc(naive, tz) {
  const guess = naive - offsetAt(naive, tz);
  return naive - offsetAt(guess, tz);
}

function toInstant(p) {
  if (p.allDay || p.utc) return p.naive;
  try {
    return zonedToUtc(p.naive, p.tz || DEFAULT_TZ);
  } catch {
    return zonedToUtc(p.naive, DEFAULT_TZ); // unknown TZID, e.g. a Windows zone name
  }
}

export function icsIso(prop) {
  const p = prop && parseDt(prop);
  return p ? new Date(toInstant(p)).toISOString() : null;
}

function weekdaysIn(y, mo, wd, nth) {
  const dim = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const days = [];
  for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, mo, d)).getUTCDay() === wd) days.push(d);
  if (!nth) return days;
  const d = days[nth > 0 ? nth - 1 : days.length + nth];
  return d === undefined ? [] : [d];
}

// Yields wall-clock start times (naive UTC ms) of a recurring event, in order.
function* occurrences(startNaive, rule, endNaive) {
  const interval = Math.max(1, +rule.INTERVAL || 1);
  const count = rule.COUNT ? +rule.COUNT : Infinity;
  let until = Infinity;
  if (rule.UNTIL) {
    const p = parseDt({ value: rule.UNTIL, params: {} });
    if (p) until = p.allDay ? p.naive + DAY - 1 : p.naive;
  }
  const d0 = new Date(startNaive);
  const tod = startNaive % DAY;
  const dayStart = startNaive - tod;
  const wkst = WD[rule.WKST || 'MO'] ?? 1;
  const byDay = rule.BYDAY ? rule.BYDAY.split(',').map((t) => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(t)).filter(Boolean) : [];

  const period = (k) => {
    switch (rule.FREQ) {
      case 'DAILY': {
        const base = startNaive + k * interval * DAY;
        return { base, list: [base] };
      }
      case 'WEEKLY': {
        const weekStart = dayStart - ((d0.getUTCDay() - wkst + 7) % 7) * DAY + k * interval * 7 * DAY;
        const days = byDay.length ? byDay.map((m) => WD[m[2]]) : [d0.getUTCDay()];
        return { base: weekStart, list: days.map((wd) => weekStart + ((wd - wkst + 7) % 7) * DAY + tod) };
      }
      case 'MONTHLY': {
        const mi = d0.getUTCMonth() + k * interval;
        const y = d0.getUTCFullYear() + Math.floor(mi / 12);
        const mo = ((mi % 12) + 12) % 12;
        const dim = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        let days;
        if (byDay.length) days = byDay.flatMap((m) => weekdaysIn(y, mo, WD[m[2]], m[1] ? +m[1] : 0));
        else if (rule.BYMONTHDAY) days = rule.BYMONTHDAY.split(',').map((v) => (+v > 0 ? +v : dim + 1 + +v));
        else days = [d0.getUTCDate()];
        return { base: Date.UTC(y, mo, 1), list: days.filter((d) => d >= 1 && d <= dim).map((d) => Date.UTC(y, mo, d) + tod) };
      }
      case 'YEARLY': {
        const y = d0.getUTCFullYear() + k * interval;
        const ms = Date.UTC(y, d0.getUTCMonth(), d0.getUTCDate()) + tod;
        return { base: Date.UTC(y, 0, 1), list: new Date(ms).getUTCMonth() === d0.getUTCMonth() ? [ms] : [] };
      }
      default:
        return { base: k === 0 ? startNaive : Infinity, list: k === 0 ? [startNaive] : [] };
    }
  };

  let n = 0;
  for (let k = 0; k < 5000; k++) {
    const { base, list } = period(k);
    if (base > endNaive) return;
    for (const ms of list.filter((x) => x >= startNaive).sort((a, b) => a - b)) {
      if (ms > until || ms > endNaive || n >= count) return;
      n++;
      yield ms;
    }
  }
}

// Expands raw VEVENTs into concrete occurrences overlapping [fromMs, toMs).
export function expandEvents(raw, fromMs, toMs) {
  const out = [];
  const endNaive = toMs + 2 * DAY;
  const overridden = new Set();
  for (const e of raw) {
    const p = e['RECURRENCE-ID']?.[0] && parseDt(e['RECURRENCE-ID'][0]);
    if (p && val(e, 'UID')) overridden.add(`${val(e, 'UID')}|${toInstant(p)}`);
  }

  for (const e of raw) {
    if (val(e, 'STATUS') === 'CANCELLED') continue;
    const sp = e.DTSTART?.[0] && parseDt(e.DTSTART[0]);
    if (!sp) continue;
    const ep = e.DTEND?.[0] && parseDt(e.DTEND[0]);
    const dur = ep ? toInstant(ep) - toInstant(sp) : sp.allDay ? DAY : 0;
    const uid = val(e, 'UID') ?? val(e, 'SUMMARY') ?? 'event';
    const isOverride = !!e['RECURRENCE-ID'];
    const rule = !isOverride && val(e, 'RRULE') ? Object.fromEntries(val(e, 'RRULE').split(';').map((kv) => kv.split('=')).map(([k, v]) => [k.toUpperCase(), v])) : null;
    const exdates = new Set(
      (e.EXDATE ?? []).flatMap((x) => x.value.split(',').map((v) => parseDt({ value: v, params: x.params })).filter(Boolean).map(toInstant)),
    );

    for (const naive of rule ? occurrences(sp.naive, rule, endNaive) : [sp.naive]) {
      const inst = toInstant({ ...sp, naive });
      if (exdates.has(inst) || (!isOverride && overridden.has(`${uid}|${inst}`))) continue;
      if (inst + Math.max(dur, 0) < fromMs || inst >= toMs) continue;
      const start = sp.allDay ? new Date(inst).toISOString().slice(0, 10) : new Date(inst).toISOString();
      out.push({
        id: `${uid}|${start}`,
        title: val(e, 'SUMMARY') ?? '(untitled)',
        start,
        end: sp.allDay ? new Date(inst + dur).toISOString().slice(0, 10) : new Date(inst + dur).toISOString(),
        allDay: sp.allDay,
        location: val(e, 'LOCATION') ?? '',
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

// ---------- deadlines feed (subscribable from Apple Calendar) ----------
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 72) {
      out.push(cur);
      cur = ' ' + ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function buildFeed(assignments, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Student Dashboard//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Deadlines'];
  for (const a of assignments) {
    const due = new Date(a.due).getTime();
    const name = a.courseName || a.course;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${esc(a.id)}@student-dashboard`,
      `DTSTAMP:${utcStamp(now)}`,
      `DTSTART:${utcStamp(due - 30 * 60000)}`,
      `DTEND:${utcStamp(due)}`,
      `SUMMARY:${esc(name ? `${name}: ${a.title}` : a.title)}`,
      ...(a.url ? [`URL:${a.url}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(a.title)}`,
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
