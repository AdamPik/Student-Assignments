// One-time helper: signs in to Microsoft with the device-code flow and prints a refresh token.
// Usage: MS_CLIENT_ID=... [MS_TENANT=common] npm run outlook-login
const clientId = process.env.MS_CLIENT_ID;
const tenant = process.env.MS_TENANT || 'common';
if (!clientId) {
  console.error('Set MS_CLIENT_ID first');
  process.exit(1);
}
const base = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;

const dc = await (
  await fetch(`${base}/devicecode`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId, scope: 'https://graph.microsoft.com/Mail.Read offline_access' }),
  })
).json();
if (!dc.device_code) {
  console.error(dc);
  process.exit(1);
}
console.log(dc.message);

for (;;) {
  await new Promise((r) => setTimeout(r, (dc.interval ?? 5) * 1000));
  const t = await (
    await fetch(`${base}/token`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: dc.device_code,
      }),
    })
  ).json();
  if (t.refresh_token) {
    console.log('\nMS_REFRESH_TOKEN (save as a GitHub secret):\n' + t.refresh_token);
    break;
  }
  if (t.error && t.error !== 'authorization_pending') {
    console.error(t.error_description ?? t.error);
    process.exit(1);
  }
}
