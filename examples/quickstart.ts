/**
 * Quickstart — run with: npx tsx examples/quickstart.ts
 * Requires: GIRIK_BASE_URL, and either GIRIK_JWT or GIRIK_EMAIL + GIRIK_PASSWORD.
 */
import { Girik, TelephonySyncError } from '../src';

async function main() {
  const baseUrl = process.env.GIRIK_BASE_URL ?? 'https://cti.girikon.ai';

  const girik = new Girik({
    baseUrl,
    auth: process.env.GIRIK_JWT ? { token: process.env.GIRIK_JWT } : undefined,
  });

  // Interactive login if no token was provided.
  if (!process.env.GIRIK_JWT) {
    const session = await girik.auth.signin(process.env.GIRIK_EMAIL!, process.env.GIRIK_PASSWORD!);
    console.log('Signed in as', session.u_email, '· org', girik.orgId, '· role', girik.role);
  }

  // 1. Mint a browser Voice token (click-to-dial entry point).
  const voice = await girik.telephony.getVoiceToken();
  console.log('Voice identity:', voice.identity);

  // 2. Pull recent call logs (normalized to a Page).
  const logs = await girik.callLogs.list({ page: 1, limit: 10 });
  console.log(`Call logs: ${logs.items.length}/${logs.total} (page ${logs.page}/${logs.totalPages})`);

  // 3. Originate a call, tolerating the 502 telephony-sync failure mode.
  try {
    const call = await girik.calls.create({ to: '+14155550123', from: '+18885551000', direction: 'outbound' });
    console.log('Created call:', call.id ?? call);
  } catch (err) {
    if (err instanceof TelephonySyncError) console.error('Provider sync failed — call not saved.');
    else throw err;
  }

  // 4. Subscribe to real-time call events.
  girik.realtime.connect();
  girik.realtime
    .on('call:connected:broadcast', (p) => console.log('connected', p))
    .on('callback:reminder', (p) => console.log('callback due:', p.sc_title))
    .on('liveTranscriptions', (p) => console.log('transcript', p.timestamp));

  // Give events a moment, then clean up.
  setTimeout(() => {
    girik.realtime.disconnect();
    process.exit(0);
  }, 5_000);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
