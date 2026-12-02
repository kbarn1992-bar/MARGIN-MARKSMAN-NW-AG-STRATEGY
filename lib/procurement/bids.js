// Input procurement: bid list, bid rounds, private vendor links, quotes and awards.
// Works on any store from lib/storage. Mirrors the AIO bid flow (see bid-format.js).
import { randomBytes } from 'node:crypto';
import { BID_FORMAT_VERSION, CLASSES, DEFAULT_ROUND_MESSAGE, UNITS, UNIT_LABEL } from './bid-format.js';
import { awardEstimate, commitOf, compareQuotes, fmt$, forecastOf, isRoundOpen, num, toCsv } from './price-math.js';

export class BidError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const text = (v, max = 200) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(text(v)) ? text(v) : null);
const CODE_RE = /^[A-Za-z0-9_-]{20,40}$/;

// ---------------------------------------------------------------- bid list

export function cleanLine(input) {
  const name = text(input.name);
  if (!name) throw new BidError('Product name is required.');
  const season = text(input.season, 20);
  if (!season) throw new BidError('Season is required.');
  const volUnit = UNITS.includes(input.volUnit) ? input.volUnit : 'gal';
  const nums = {};
  for (const key of ['volume', 'onHand', 'commit']) {
    const n = num(input[key]);
    if (n !== null && n < 0) throw new BidError(`${key} can't be negative.`);
    nums[key] = n;
  }
  return {
    season,
    name,
    class: CLASSES.includes(input.class) ? input.class : 'Other',
    ai: text(input.ai) || null,
    volUnit,
    ...nums,
    notes: text(input.notes, 500) || null,
  };
}

export async function saveLine(store, input) {
  const line = cleanLine(input);
  return input.id ? store.update('bidLines', input.id, line) : store.insert('bidLines', line);
}

// -------------------------------------------------------------- bid rounds

export async function saveRound(store, input) {
  const title = text(input.title);
  if (!title) throw new BidError('Give the round a title vendors will see.');
  const lineIds = [...new Set((input.lineIds || []).map(String))];
  if (!lineIds.length) throw new BidError('Pick at least one product for this round.');
  const round = {
    season: text(input.season, 20),
    title,
    due: isoDate(input.due),
    message: text(input.message, 2000) || DEFAULT_ROUND_MESSAGE,
    lineIds,
    status: input.status === 'closed' ? 'closed' : 'open',
    awardsPublished: Boolean(input.awardsPublished),
    formatVersion: BID_FORMAT_VERSION,
  };
  return input.id ? store.update('bidRounds', input.id, round) : store.insert('bidRounds', round);
}

export async function setRoundStatus(store, roundId, status) {
  return store.update('bidRounds', roundId, {
    status: status === 'closed' ? 'closed' : 'open',
    ...(status === 'closed' ? { closedAt: Date.now() } : {}),
  });
}

export async function publishAwards(store, roundId, publish = true) {
  return store.update(
    'bidRounds',
    roundId,
    publish ? { awardsPublished: true, publishedAt: Date.now(), status: 'closed' } : { awardsPublished: false },
  );
}

// ------------------------------------------------------------ vendor links

export const newCode = () => randomBytes(18).toString('base64url');

export async function createLink(store, { roundId, seller, email, contact }) {
  const name = text(seller);
  if (!name) throw new BidError('Who is the link for?');
  const round = await store.get('bidRounds', String(roundId || ''));
  if (!round) throw new BidError('Save the bid round first.', 404);
  return store.insert('bidLinks', {
    code: newCode(),
    roundId: round.id,
    season: round.season,
    seller: name,
    email: text(email).toLowerCase() || null,
    contact: text(contact) || null,
    openedAt: null,
    submittedAt: null,
    count: 0,
    off: false,
  });
}

export async function turnOffLink(store, linkId) {
  return store.update('bidLinks', linkId, { off: true, offAt: Date.now() });
}

export async function listLinks(store, roundId) {
  const [links, quotes] = await Promise.all([store.list('bidLinks', { where: { roundId } }), store.list('quotes', { where: { roundId } })]);
  return links
    .filter((l) => !l.off)
    .map((l) => ({ ...l, priced: quotes.filter((q) => q.linkCode === l.code && q.price !== null).length }))
    .sort((a, b) => a.seller.localeCompare(b.seller));
}

async function linkFor(store, code) {
  const c = String(code || '');
  if (!CODE_RE.test(c)) throw new BidError('This link isn’t right. Ask for a new one.', 404);
  const [link] = await store.list('bidLinks', { where: { code: c } });
  if (!link || link.off) throw new BidError('This link was turned off. Ask for a new one.', 404);
  return link;
}

async function roundFor(store, link) {
  const round = await store.get('bidRounds', link.roundId);
  if (!round) throw new BidError('This bid isn’t available any more.', 404);
  return round;
}

// ------------------------------------------------------------- vendor page

// What a vendor sees: product, forecast volume, unit, and only their own prices.
export async function portalView(store, code, { today, farmName = '' }) {
  const link = await linkFor(store, code);
  const round = await roundFor(store, link);
  const [allLines, myQuotes] = await Promise.all([store.list('bidLines'), store.list('quotes', { where: { linkCode: link.code } })]);
  const byId = new Map(allLines.map((l) => [l.id, l]));
  const lines = round.lineIds
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((l) => {
      const q = myQuotes.find((x) => x.lineId === l.id);
      return {
        key: l.id,
        name: l.name,
        class: l.class,
        ai: l.ai && !/^(none|n\/a)$/i.test(l.ai) ? l.ai : null,
        forecast: forecastOf(l),
        unit: l.volUnit,
        mine: q ? { price: q.price, unit: q.unit, discount: q.discount, note: q.note, alt: q.altProduct, at: q.submittedAt } : null,
      };
    })
    .sort((a, b) => String(a.class).localeCompare(String(b.class)) || a.name.localeCompare(b.name));

  let awards = null;
  if (round.awardsPublished) {
    awards = myQuotes
      .filter((q) => q.award)
      .map((q) => {
        const line = byId.get(q.lineId);
        const volume = line ? commitOf(line) : null;
        return {
          name: line ? line.name : q.lineId,
          volume,
          unit: line?.volUnit || null,
          price: q.price,
          priceUnit: q.unit,
          discount: q.discount,
          est: line && volume !== null ? awardEstimate(volume, line.volUnit, q) : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    farmName,
    seller: link.seller,
    title: round.title,
    season: round.season,
    due: round.due,
    message: round.message,
    open: isRoundOpen(round, today),
    submittedAt: link.submittedAt,
    lines,
    awards,
    publishedAt: round.publishedAt || null,
    units: UNITS,
    unitLabels: UNIT_LABEL,
  };
}

export async function markOpened(store, code) {
  const link = await linkFor(store, code);
  if (!link.openedAt) await store.update('bidLinks', link.id, { openedAt: Date.now() });
}

// entries: [{ key: lineId, price, unit, discount (percent), note, alt }]
export async function portalSubmit(store, code, entries, { today }) {
  const link = await linkFor(store, code);
  const round = await roundFor(store, link);
  if (!isRoundOpen(round, today)) throw new BidError('This bid is closed, so prices can’t be changed.', 409);
  const allowed = new Set(round.lineIds);
  const existing = await store.list('quotes', { where: { linkCode: link.code } });
  const now = Date.now();
  let saved = 0;
  for (const e of (Array.isArray(entries) ? entries : []).slice(0, 500)) {
    if (!e || !allowed.has(e.key)) continue;
    const prior = existing.find((q) => q.lineId === e.key);
    const price = num(e.price);
    if (price === null) {
      if (prior) await store.remove('quotes', prior.id); // cleared = no bid on that product
      continue;
    }
    if (price < 0 || price > 1e7) throw new BidError('One of the prices doesn’t look right.');
    const d = num(e.discount);
    const quote = {
      roundId: round.id,
      lineId: e.key,
      season: round.season,
      seller: link.seller,
      linkCode: link.code,
      price,
      unit: UNITS.includes(e.unit) ? e.unit : 'gal',
      discount: d === null ? null : Math.max(0, Math.min(d, 100)) / 100,
      note: e.note ? text(e.note, 500) : null,
      altProduct: e.alt ? text(e.alt) : null,
      source: 'Bid link',
      submittedAt: now,
      award: prior?.award || false,
    };
    if (prior) await store.update('quotes', prior.id, quote);
    else await store.insert('quotes', quote);
    saved++;
  }
  await store.update('bidLinks', link.id, { submittedAt: now, count: saved });
  return { saved };
}

// Manual quote typed in by the operator (phone/email bid). Same shape as a link quote.
export async function addManualQuote(store, { roundId, lineId, seller, price, unit, discount, note, altProduct }) {
  const round = await store.get('bidRounds', roundId);
  if (!round || !round.lineIds.includes(lineId)) throw new BidError('Unknown round or product.', 404);
  const p = num(price);
  if (p === null || p < 0) throw new BidError('Enter a price.');
  if (!text(seller)) throw new BidError('Enter the seller.');
  const d = num(discount);
  return store.insert('quotes', {
    roundId,
    lineId,
    season: round.season,
    seller: text(seller),
    linkCode: null,
    price: p,
    unit: UNITS.includes(unit) ? unit : 'gal',
    discount: d === null ? null : Math.max(0, Math.min(d, 100)) / 100,
    note: text(note, 500) || null,
    altProduct: text(altProduct) || null,
    source: 'Manual',
    submittedAt: Date.now(),
    award: false,
  });
}

// --------------------------------------------------------------- awarding

// One seller per product: awarding a quote un-awards the others on that line.
export async function awardQuote(store, quoteId, award = true) {
  const quote = await store.get('quotes', quoteId);
  if (!quote) throw new BidError('Quote not found.', 404);
  if (award) {
    const others = await store.list('quotes', { where: { roundId: quote.roundId, lineId: quote.lineId } });
    for (const o of others) if (o.id !== quote.id && o.award) await store.update('quotes', o.id, { award: false });
  }
  return store.update('quotes', quote.id, { award: Boolean(award) });
}

// Bid sheet: every line on the round with every quote normalised and cheapest first.
export async function roundComparison(store, roundId) {
  const round = await store.get('bidRounds', roundId);
  if (!round) throw new BidError('Round not found.', 404);
  const [lines, quotes] = await Promise.all([store.list('bidLines'), store.list('quotes', { where: { roundId } })]);
  const byId = new Map(lines.map((l) => [l.id, l]));
  const rows = round.lineIds
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((line) => {
      const offers = compareQuotes(
        quotes.filter((q) => q.lineId === line.id),
        line,
      );
      const awarded = offers.find((o) => o.award) || null;
      const commit = commitOf(line);
      return {
        line,
        forecast: forecastOf(line),
        commit,
        offers,
        best: offers.find((o) => o.net !== null) || null,
        awarded,
        awardEst: awarded && commit !== null ? awardEstimate(commit, line.volUnit, awarded) : null,
      };
    });
  const awardTotal = Math.round(rows.reduce((s, r) => s + (r.awardEst || 0), 0) * 100) / 100;
  return { round, rows, awardTotal, awardedCount: rows.filter((r) => r.awarded).length };
}

export function comparisonCsv(comparison) {
  const out = [
    [
      'Class',
      'Product',
      'AI',
      'Forecast',
      'Commit',
      'Unit',
      'Seller',
      'Price',
      'Price unit',
      'Discount %',
      'Net per base unit',
      'Base unit',
      'Alternative',
      'Note',
      'Source',
      'Awarded',
    ],
  ];
  for (const r of comparison.rows) {
    if (!r.offers.length) out.push([r.line.class, r.line.name, r.line.ai, r.forecast, r.commit, r.line.volUnit, 'No bids']);
    for (const o of r.offers) {
      out.push([
        r.line.class,
        r.line.name,
        r.line.ai,
        r.forecast,
        r.commit,
        r.line.volUnit,
        o.seller,
        o.price,
        o.unit,
        o.discount ? Math.round(o.discount * 1000) / 10 : '',
        o.net !== null ? Math.round(o.net * 10000) / 10000 : '',
        o.baseUnit,
        o.altProduct,
        o.note,
        o.source,
        o.award ? 'yes' : '',
      ]);
    }
  }
  return toCsv(out);
}

// ------------------------------------------------------------------ emails

export const linkUrl = (baseUrl, code) => `${baseUrl}/bid/${code}`;

const firstName = (contact) => (contact ? ` ${contact.split(' ')[0]}` : '');

// Invite email as a mailto: link, opened in the operator's own mail app (nothing is sent by the server).
export function inviteMailto({ link, round, farmName, baseUrl }) {
  const due = round.due
    ? new Date(`${round.due}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
    : null;
  const subject = `${farmName} — ${round.title}`;
  const body =
    `Hi${firstName(link.contact)},\n\n${round.message || DEFAULT_ROUND_MESSAGE}\n\n` +
    `Your private bid link (no login needed):\n${linkUrl(baseUrl, link.code)}\n\n` +
    `It lists the products with our forecast volumes. Enter a price for each one you can supply and press Submit. ` +
    `You can come back and change your prices${due ? ` until ${due}` : ' until bidding closes'}.\n\nThank you,\n${farmName}`;
  return `mailto:${encodeURIComponent(link.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function awardsMailto({ link, round, farmName, baseUrl, awards }) {
  const subject = `${farmName} — ${round.title}: awarded products`;
  const rows = awards
    .map(
      (a) =>
        `  • ${a.name}: ${Math.round(a.volume || 0).toLocaleString()} ${UNIT_LABEL[a.unit] || a.unit} at ${fmt$(a.price)}/${UNIT_LABEL[a.priceUnit] || a.priceUnit}${a.discount ? ` less ${Math.round(a.discount * 1000) / 10}%` : ''}`,
    )
    .join('\n');
  const body = awards.length
    ? `Hi${firstName(link.contact)},\n\nThank you for your bid. ${farmName} is awarding you the following for ${round.season}, with the volumes we expect to commit to:\n\n${rows}\n\nThe same list is on your bid link: ${linkUrl(baseUrl, link.code)}\n\nThank you,\n${farmName}`
    : `Hi${firstName(link.contact)},\n\nThank you for bidding on ${round.title}. We won’t be awarding you any products on this round.\n\nThank you,\n${farmName}`;
  return `mailto:${encodeURIComponent(link.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
