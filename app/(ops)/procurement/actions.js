'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireOperator } from '../../../lib/session.js';
import { db } from '../../../lib/runtime.js';
import {
  BidError,
  addManualQuote,
  awardQuote,
  createLink,
  publishAwards,
  saveLine,
  saveRound,
  setRoundStatus,
  turnOffLink,
} from '../../../lib/procurement/bids.js';

const back = (path, msg, err) => redirect(`${path}${path.includes('?') ? '&' : '?'}${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);

async function run(path, fn, okMsg) {
  await requireOperator();
  try {
    await fn(db());
  } catch (error) {
    if (error instanceof BidError) back(path, error.message, true);
    throw error;
  }
  revalidatePath('/procurement', 'layout');
  back(path, okMsg);
}

const obj = (fd) => Object.fromEntries(fd.entries());

export async function addLineAction(fd) {
  const data = obj(fd);
  await run(`/procurement?season=${encodeURIComponent(data.season || '')}`, (s) => saveLine(s, data), `${data.name} is on the bid list.`);
}

export async function deleteLineAction(fd) {
  await run(
    `/procurement?season=${encodeURIComponent(fd.get('season') || '')}`,
    (s) => s.remove('bidLines', String(fd.get('id'))),
    'Removed from the bid list.',
  );
}

export async function createRoundAction(fd) {
  const data = { ...obj(fd), lineIds: fd.getAll('lineIds') };
  let id;
  await requireOperator();
  try {
    id = (await saveRound(db(), data)).id;
  } catch (error) {
    if (error instanceof BidError) back(`/procurement?season=${encodeURIComponent(data.season || '')}`, error.message, true);
    throw error;
  }
  revalidatePath('/procurement', 'layout');
  redirect(`/procurement/rounds/${id}?msg=${encodeURIComponent('Bid round saved. Now make a link for each vendor.')}`);
}

const roundPath = (fd) => `/procurement/rounds/${encodeURIComponent(fd.get('roundId'))}`;

export async function createLinkAction(fd) {
  await run(roundPath(fd), (s) => createLink(s, obj(fd)), `Link made for ${fd.get('seller')}.`);
}
export async function turnOffLinkAction(fd) {
  await run(roundPath(fd), (s) => turnOffLink(s, String(fd.get('linkId'))), 'Link turned off. Prices already sent stay.');
}
export async function setStatusAction(fd) {
  const status = fd.get('status');
  await run(
    roundPath(fd),
    (s) => setRoundStatus(s, String(fd.get('roundId')), status),
    status === 'closed' ? 'Bidding closed.' : 'Bidding reopened.',
  );
}
export async function publishAction(fd) {
  const on = fd.get('publish') === '1';
  await run(
    roundPath(fd),
    (s) => publishAwards(s, String(fd.get('roundId')), on),
    on ? 'Awards published to each vendor’s link.' : 'Awards taken off the vendor links.',
  );
}
export async function awardAction(fd) {
  const on = fd.get('award') === '1';
  await run(roundPath(fd), (s) => awardQuote(s, String(fd.get('quoteId')), on), on ? 'Awarded.' : 'Award removed.');
}
export async function manualQuoteAction(fd) {
  await run(roundPath(fd), (s) => addManualQuote(s, obj(fd)), 'Price added.');
}
