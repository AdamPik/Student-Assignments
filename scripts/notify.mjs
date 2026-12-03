// Telegram alerts, sent from the scheduled refresh job. Dedupe state lives in data.state.notified.
const TZ = 'Asia/Jerusalem';
const KITE_KNOTS = 14;
const WEEK = 7 * 864e5;

// Tweak this to change which emails count as "important". Hebrew keywords included.
const IMPORTANT =
  /class\s?room|room change|location change|changed|cancel|postpone|resched|moved to|urgent|exam|quiz|extension|כיתה|חדר|שינוי|בוטל|נדחה|הוחלף|מבחן|בחינה|דחוף|הארכה/i;

const local = (d) => d.toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T'); // YYYY-MM-DDTHH:mm:ss
const fmt = (iso) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

export async function notify(data, now = new Date(), env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chat = env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;

  const dry = env.NOTIFY_DRY_RUN === '1';
  const sent = (data.state.notified ??= {});
  for (const [k, at] of Object.entries(sent)) if (now - new Date(at) > WEEK) delete sent[k];

  async function send(key, text) {
    if (sent[key]) return;
    if (dry) {
      console.log(`[dry-run] ${key}\n${text}\n`);
      return;
    }
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
    if (!res.ok) {
      console.error(`telegram: HTTP ${res.status} ${await res.text()}`);
      return; // not recorded, so it is retried on the next run
    }
    sent[key] = now.toISOString();
  }

  const nowLocal = local(now);
  const hourNow = +nowLocal.slice(11, 13);

  // Deadlines due within 24h
  for (const a of data.assignments) {
    const ms = new Date(a.due) - now;
    if (ms > 0 && ms <= 864e5) {
      await send(`due:${a.id}`, `⏰ Due soon: ${a.title}\n${a.courseName || a.course ? (a.courseName || a.course) + ' · ' : ''}${fmt(a.due)}${a.url ? '\n' + a.url : ''}`);
    }
  }

  // Heads-up for tomorrow: daytime wind of 14+ knots in the forecast, sent once, in the afternoon/evening (15:00-21:59 Haifa)
  const tomorrow = local(new Date(+now + 864e5)).slice(0, 10);
  const windy = data.wind.filter((w) => w.time.slice(0, 10) === tomorrow && +w.time.slice(11, 13) >= 8 && +w.time.slice(11, 13) <= 19 && Math.round(w.speed) >= KITE_KNOTS);
  if (windy.length && hourNow >= 15 && hourNow <= 21) {
    const peak = windy.reduce((b, w) => (w.speed > b.speed ? w : b));
    const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(peak.dir / 45) % 8];
    const label = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${tomorrow}T12:00:00Z`));
    await send(
      `wind:${tomorrow}`,
      `🪁 Windy tomorrow (${label})\nUp to ${Math.round(peak.speed)} kn ${compass}, gusts ${Math.round(peak.gust)}\n${KITE_KNOTS}+ kn from ${windy[0].time.slice(11)} to ${windy.at(-1).time.slice(11)}`,
    );
  }

  // Important unread emails from the last 6 hours
  for (const m of data.emails) {
    if (!m.unread || now - new Date(m.received) > 6 * 36e5) continue;
    if (IMPORTANT.test(`${m.subject} ${m.preview}`)) {
      await send(`mail:${m.id}`, `📧 Important email from ${m.from}\n${m.subject}\n${m.preview}`);
    }
  }

  // Morning summary (first run between 07:00 and 11:59 Haifa time)
  if (hourNow >= 7 && hourNow < 12) {
    const soon = data.assignments.filter((a) => new Date(a.due) > now && new Date(a.due) - now <= 3 * 864e5).slice(0, 6);
    const unread = data.emails.filter((m) => m.unread).length;
    const today = data.wind.filter((w) => w.time.slice(0, 10) === nowLocal.slice(0, 10) && +w.time.slice(11, 13) >= 8 && +w.time.slice(11, 13) <= 19);
    const peak = today.reduce((b, w) => (!b || w.speed > b.speed ? w : b), null);
    const todayStr = nowLocal.slice(0, 10);
    const todays = (data.events ?? [])
      .filter((e) => (e.allDay ? e.start <= todayStr && e.end > todayStr : local(new Date(e.start)).slice(0, 10) === todayStr))
      .slice(0, 8);
    const lines = [
      '☀️ Good morning',
      todays.length
        ? "Today's events:\n" +
          todays.map((e) => `• ${e.allDay ? 'All day' : local(new Date(e.start)).slice(11, 16)} ${e.title}${e.location ? ' @ ' + e.location : ''}`).join('\n')
        : '',
      soon.length ? 'Due in the next 3 days:\n' + soon.map((a) => `• ${a.title} (${fmt(a.due)})`).join('\n') : 'Nothing due in the next 3 days.',
      `Unread emails: ${unread}`,
      peak ? `Wind today: up to ${Math.round(peak.speed)} kn around ${peak.time.slice(11)}` : '',
    ];
    await send(`daily:${nowLocal.slice(0, 10)}`, lines.filter(Boolean).join('\n\n'));
  }
}
