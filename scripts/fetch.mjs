// Fetches Moodle deadlines, Apple Calendar events, Outlook inbox and Haifa wind, then writes an encrypted public/data.enc.json.
// Each source fails independently: on error the previous data for that source is kept.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { decrypt, encrypt } from './crypto.mjs';
import { buildFeed, expandEvents, icsIso, parseIcs, val } from './ics.mjs';
import { fetchGmail } from './gmail.mjs';
import { notify } from './notify.mjs';

const OUT = 'public/data.enc.json';
const passphrase = process.env.DASHBOARD_PASSPHRASE;
if (!passphrase) {
  console.error('DASHBOARD_PASSPHRASE is required');
  process.exit(1);
}

let prev = {};
try {
  prev = await decrypt(JSON.parse(await readFile(OUT, 'utf8')), passphrase);
} catch {
  // first run, or passphrase changed
}

const now = new Date().toISOString();
const next = {
  updatedAt: now,
  assignments: prev.assignments ?? [],
  events: prev.events ?? [],
  feed: prev.feed,
  emails: prev.emails ?? [],
  mailBy: { ...prev.mailBy },
  wind: prev.wind ?? [],
  state: { ...prev.state },
  status: { ...prev.status },
};

async function source(name, configured, fn) {
  if (!configured) {
    next.status[name] = { configured: false };
    return;
  }
  try {
    await fn();
    next.status[name] = { configured: true, ok: true, at: now };
    console.log(`${name}: ok`);
  } catch (err) {
    next.status[name] = { configured: true, ok: false, at: prev.status?.[name]?.at, error: String(err.message ?? err) };
    console.error(`${name}: FAILED - ${err.message ?? err}`);
  }
}

// ---------- Moodle (calendar export ICS) ----------
let courseNames = {};
try {
  courseNames = JSON.parse(await readFile('course-names.json', 'utf8'));
} catch {
  // optional file: { "234114": "Introduction to CS" }
}

await source('moodle', !!process.env.MOODLE_ICS_URL, async () => {
  const res = await fetch(process.env.MOODLE_ICS_URL);
  if (!res.ok) throw new Error(`Moodle ICS HTTP ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('Response is not an ICS calendar (is the URL correct?)');
  const cutoff = Date.now() - 14 * 864e5;
  next.assignments = parseIcs(text)
    .map((e) => {
      const course = (val(e, 'CATEGORIES') ?? '').trim();
      return {
        id: val(e, 'UID'),
        title: val(e, 'SUMMARY') ?? '(untitled)',
        course,
        courseName: courseNames[course] ?? '',
        due: icsIso(e.DTEND?.[0] ?? e.DTSTART?.[0]),
        url: val(e, 'URL') ?? '',
        description: (val(e, 'DESCRIPTION') ?? '').slice(0, 500),
      };
    })
    .filter((e) => e.id && e.due && new Date(e.due).getTime() >= cutoff)
    .sort((a, b) => a.due.localeCompare(b.due));
});

// Deadlines feed for Apple Calendar. The file name is derived from the passphrase, so the URL is unguessable;
// it is gitignored (not committed) and only exists in the deployed site.
if (process.env.MOODLE_ICS_URL) {
  const token = createHmac('sha256', passphrase).update('calendar-feed').digest('hex').slice(0, 24);
  next.feed = { path: `cal-${token}.ics` };
  await mkdir('public', { recursive: true });
  await writeFile(`public/${next.feed.path}`, buildFeed(next.assignments));
}

// ---------- Apple Calendar (iCloud public calendar links; several allowed, separated by spaces/commas/newlines) ----------
await source('apple', !!process.env.APPLE_ICS_URL?.trim(), async () => {
  const urls = process.env.APPLE_ICS_URL.split(/[\s,]+/).filter(Boolean);
  const nowMs = Date.now();
  const all = [];
  for (const [i, url] of urls.entries()) {
    const res = await fetch(url.replace(/^webcal/i, 'https'));
    if (!res.ok) throw new Error(`iCloud calendar #${i + 1} HTTP ${res.status}`);
    const text = await res.text();
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error(`Link #${i + 1} is not an ICS calendar (is the link correct?)`);
    all.push(...expandEvents(parseIcs(text), nowMs - 7 * 864e5, nowMs + 120 * 864e5).map((e) => ({ ...e, id: `${i}:${e.id}` })));
  }
  next.events = all
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 1000)
    .map(({ id, title, start, end, allDay, location }) => ({ id, title, start, end, allDay, location }));
});

// ---------- Outlook (Microsoft Graph, delegated refresh token) ----------
const msRefresh = next.state.msRefreshToken ?? process.env.MS_REFRESH_TOKEN;
await source('outlook', !!(process.env.MS_CLIENT_ID && msRefresh), async () => {
  const tenant = process.env.MS_TENANT || 'common';
  const tokenRes = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: process.env.MS_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: msRefresh,
      scope: 'https://graph.microsoft.com/Mail.Read offline_access',
    }),
  });
  const token = await tokenRes.json();
  if (!tokenRes.ok) throw new Error(`Microsoft token error: ${token.error_description ?? token.error}`);
  // Refresh tokens rotate; keep the newest one inside the encrypted state.
  if (token.refresh_token) next.state.msRefreshToken = token.refresh_token;

  const url =
    'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$top=25&$orderby=receivedDateTime desc' +
    '&$select=id,subject,from,receivedDateTime,bodyPreview,isRead,webLink';
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token.access_token}` } });
  if (!res.ok) throw new Error(`Graph HTTP ${res.status}`);
  const { value } = await res.json();
  next.mailBy.outlook = value.map((m) => ({
    id: m.id,
    subject: m.subject || '(no subject)',
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
    received: m.receivedDateTime,
    preview: (m.bodyPreview ?? '').slice(0, 200),
    unread: !m.isRead,
    url: m.webLink,
  }));
});

  // ---------- Gmail (school mail forwarded to a Gmail label, read over IMAP with an app password) ----------
  await source('gmail', !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD), async () => {
    next.mailBy.gmail = await fetchGmail({
      user: process.env.GMAIL_USER,
      password: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, ''),
      label: process.env.GMAIL_LABEL?.trim() || 'INBOX',
    });
  });

  next.emails = Object.values(next.mailBy)
    .flat()
    .sort((a, b) => b.received.localeCompare(a.received))
    .slice(0, 25);

// ---------- Haifa wind (Open-Meteo, no API key) ----------
await source('wind', true, async () => {
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=32.794&longitude=34.9896' +
    '&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn' +
    '&timezone=Asia%2FJerusalem&forecast_days=7';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const { hourly } = await res.json();
  next.wind = hourly.time.map((t, i) => ({
    time: t, // local Haifa time, e.g. 2026-12-03T14:00
    speed: hourly.wind_speed_10m[i],
    gust: hourly.wind_gusts_10m[i],
    dir: hourly.wind_direction_10m[i],
  }));
});

try {
  await notify(next);
} catch (err) {
  console.error(`notify: FAILED - ${err.message ?? err}`);
}

await mkdir('public', { recursive: true });
await writeFile(OUT, JSON.stringify(await encrypt(next, passphrase)));
console.log(`Wrote ${OUT}`);
