// Vendor bid link API. No sign-in: the unguessable link code is the key (as in AIO).
import { db, farmName, farmToday } from '../../../../lib/runtime.js';
import { BidError, markOpened, portalSubmit, portalView } from '../../../../lib/procurement/bids.js';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function handle(fn) {
  try {
    return json(await fn());
  } catch (error) {
    if (error instanceof BidError) return json({ error: error.message }, error.status);
    console.error('bid link error', error);
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
}

export async function GET(_req, { params }) {
  const { code } = await params;
  return handle(async () => {
    const store = db();
    const view = await portalView(store, code, { today: farmToday(), farmName: farmName() });
    await markOpened(store, code);
    return view;
  });
}

export async function POST(req, { params }) {
  const { code } = await params;
  return handle(async () => {
    if (Number(req.headers.get('content-length') || 0) > 200_000) throw new BidError('That’s too much data.', 413);
    const body = await req.json().catch(() => ({}));
    const store = db();
    const { saved } = await portalSubmit(store, code, body.entries, { today: farmToday() });
    return { saved, ...(await portalView(store, code, { today: farmToday(), farmName: farmName() })) };
  });
}
