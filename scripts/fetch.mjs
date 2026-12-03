// Fetches Moodle deadlines, Outlook inbox and Haifa wind, then writes an encrypted public/data.enc.json.
// Each source fails independently: on error the previous data for that source is kept.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { decrypt, encrypt } from './crypto.mjs';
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
  emails: prev.emails ?? [],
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
function parseIcs(text) {
  const unescape = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const events = [];
  let cur = null;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT') {
      if (cur) events.push(cur);
      cur = null;
    } else if (cur) {
      const i = line.indexOf(':');
      if (i > 0) cur[line.slice(0, i).split(';')[0]] = unescape(line.slice(i + 1));
    }
  }
  return events;
}

function icsDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/.exec(v ?? '');
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))).toISOString();
}

await source('moodle', !!process.env.MOODLE_ICS_URL, async () => {
  const res = await fetch(process.env.MOODLE_ICS_URL);
  if (!res.ok) throw new Error(`Moodle ICS HTTP ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('Response is not an ICS calendar (is the URL correct?)');
  const cutoff = Date.now() - 14 * 864e5;
  next.assignments = parseIcs(text)
    .map((e) => ({
      id: e.UID,
      title: e.SUMMARY ?? '(untitled)',
      course: e.CATEGORIES ?? '',
      due: icsDate(e.DTEND ?? e.DTSTART),
      url: e.URL ?? '',
      description: (e.DESCRIPTION ?? '').slice(0, 500),
    }))
    .filter((e) => e.id && e.due && new Date(e.due).getTime() >= cutoff)
    .sort((a, b) => a.due.localeCompare(b.due));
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
  next.emails = value.map((m) => ({
    id: m.id,
    subject: m.subject || '(no subject)',
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
    received: m.receivedDateTime,
    preview: (m.bodyPreview ?? '').slice(0, 200),
    unread: !m.isRead,
    url: m.webLink,
  }));
});

// ---------- Haifa wind (Open-Meteo, no API key) ----------
await source('wind', true, async () => {
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=32.794&longitude=34.9896' +
    '&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn' +
    '&timezone=Asia%2FJerusalem&forecast_days=3';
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
