// Reads recent mail from one Gmail label over IMAP (read-only). Used for school mail forwarded to Gmail.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

export async function toEmail(msg, label) {
  let preview = '';
  try {
    const parsed = await simpleParser(msg.source);
    preview = (parsed.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  } catch {
    // truncated MIME may not parse; the subject is still useful
  }
  const from = msg.envelope.from?.[0];
  const messageId = msg.envelope.messageId;
  return {
    id: `gmail:${msg.uid}`,
    subject: msg.envelope.subject || '(no subject)',
    from: from?.name || from?.address || '',
    received: new Date(msg.internalDate).toISOString(),
    preview,
    unread: !msg.flags?.has('\\Seen'),
    url: messageId
      ? `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`rfc822msgid:${messageId}`)}`
      : `https://mail.google.com/mail/u/0/#label/${encodeURIComponent(label)}`,
  };
}

export async function fetchGmail({ user, password, label = 'INBOX', limit = 25 }) {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass: password }, logger: false });
  client.on('error', () => {}); // surfaced through the awaited calls below
  await client.connect();
  const emails = [];
  try {
    const lock = await client.getMailboxLock(label, { readOnly: true });
    try {
      const total = client.mailbox.exists;
      if (total > 0) {
        const range = `${Math.max(1, total - limit + 1)}:*`;
        for await (const msg of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, source: { maxLength: 8000 } })) {
          emails.push(await toEmail(msg, label));
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return emails.sort((a, b) => b.received.localeCompare(a.received));
}
