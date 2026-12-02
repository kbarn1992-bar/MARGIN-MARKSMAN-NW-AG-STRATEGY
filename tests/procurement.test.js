import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../lib/storage/memory.js';
import {
  BidError,
  addManualQuote,
  awardQuote,
  comparisonCsv,
  createLink,
  inviteMailto,
  listLinks,
  portalSubmit,
  portalView,
  publishAwards,
  roundComparison,
  saveLine,
  saveRound,
  setRoundStatus,
  turnOffLink,
} from '../lib/procurement/bids.js';
import { awardEstimate, commitOf, convert, forecastOf, isRoundOpen, quoteMath, toCsv } from '../lib/procurement/price-math.js';

const today = '2027-01-10';

async function setup() {
  const store = createMemoryStore();
  const gly = await saveLine(store, {
    season: '2027',
    name: 'Glyphosate 5.5',
    class: 'Herbicide',
    ai: 'glyphosate',
    volume: '1,000',
    onHand: '200',
    volUnit: 'gal',
  });
  const urea = await saveLine(store, {
    season: '2027',
    name: 'Urea 46-0-0',
    class: 'Dry Fert',
    volume: 40000,
    volUnit: 'lb',
    commit: 30000,
  });
  const round = await saveRound(store, { season: '2027', title: '2027 bid', due: '2027-01-20', lineIds: [gly.id, urea.id] });
  const a = await createLink(store, { roundId: round.id, seller: 'Valley Ag', email: 'Sales@Valley.test', contact: 'Pat Doe' });
  const b = await createLink(store, { roundId: round.id, seller: 'River Supply' });
  return { store, gly, urea, round, a, b };
}

describe('price math (AIO format)', () => {
  it('forecast = need - on hand; commit = own number or forecast x 95%', () => {
    expect(forecastOf({ volume: 1000, onHand: 200 })).toBe(800);
    expect(forecastOf({ volume: 100, onHand: 300 })).toBe(0);
    expect(forecastOf({})).toBeNull();
    expect(commitOf({ volume: 1000, onHand: 200 })).toBe(760);
    expect(commitOf({ volume: 1000, commit: 500 })).toBe(500);
  });
  it('compares in base units after discount', () => {
    expect(quoteMath({ price: 10, unit: 'qt' }, 'vol').net).toBe(40);
    expect(quoteMath({ price: 600, unit: 'ton', discount: 0.05 }, 'wt').net).toBeCloseTo(0.285);
    expect(convert(2, 'ton', 'lb')).toBe(4000);
    expect(convert(1, 'gal', 'lb')).toBeNull();
    expect(awardEstimate(760, 'gal', { price: 20, unit: 'gal', discount: 0.1 })).toBe(13680);
  });
  it('closes on status or after the due date', () => {
    expect(isRoundOpen({ status: 'open', due: '2027-01-20' }, '2027-01-20')).toBe(true);
    expect(isRoundOpen({ status: 'open', due: '2027-01-20' }, '2027-01-21')).toBe(false);
    expect(isRoundOpen({ status: 'closed' }, today)).toBe(false);
  });
  it('blocks spreadsheet formulas in CSV', () => {
    expect(toCsv([['=HYPERLINK("x")', 'a,b']])).toBe(`"'=HYPERLINK(""x"")","a,b"\n`);
  });
});

describe('bid rounds and vendor links', () => {
  it('validates the bid list and round', async () => {
    const store = createMemoryStore();
    await expect(saveLine(store, { season: '2027' })).rejects.toThrow(BidError);
    await expect(saveLine(store, { season: '2027', name: 'X', volume: -1 })).rejects.toThrow(/negative/);
    await expect(saveRound(store, { title: 'x', lineIds: [] })).rejects.toThrow(/at least one/);
  });

  it('shows a vendor only their products, forecast and own prices', async () => {
    const { store, a, b, gly } = await setup();
    expect(a.code).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(a.email).toBe('sales@valley.test');
    const view = await portalView(store, a.code, { today, farmName: 'Test Farms' });
    expect(view.seller).toBe('Valley Ag');
    expect(view.open).toBe(true);
    expect(view.lines.map((l) => [l.name, l.forecast, l.unit])).toEqual([
      ['Urea 46-0-0', 40000, 'lb'],
      ['Glyphosate 5.5', 800, 'gal'],
    ]);
    await portalSubmit(store, b.code, [{ key: gly.id, price: '18', unit: 'gal' }], { today });
    const again = await portalView(store, a.code, { today });
    expect(again.lines.every((l) => l.mine === null)).toBe(true);
  });

  it('saves, updates and clears quotes; refuses after close', async () => {
    const { store, a, gly, urea, round } = await setup();
    const r1 = await portalSubmit(
      store,
      a.code,
      [
        { key: gly.id, price: '$21.50', unit: 'gal', discount: '2', note: '2.5 gal jugs', alt: '' },
        { key: urea.id, price: '640', unit: 'ton' },
        { key: 'not-on-round', price: '1' },
      ],
      { today },
    );
    expect(r1.saved).toBe(2);
    let quotes = await store.list('quotes');
    expect(quotes).toHaveLength(2);
    expect(quotes.find((q) => q.lineId === gly.id)).toMatchObject({
      price: 21.5,
      discount: 0.02,
      note: '2.5 gal jugs',
      seller: 'Valley Ag',
      source: 'Bid link',
    });
    await portalSubmit(
      store,
      a.code,
      [
        { key: gly.id, price: '20' },
        { key: urea.id, price: '' },
      ],
      { today },
    );
    quotes = await store.list('quotes');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].price).toBe(20);
    await expect(portalSubmit(store, a.code, [{ key: gly.id, price: '-5' }], { today })).rejects.toThrow(/doesn’t look right/);
    await setRoundStatus(store, round.id, 'closed');
    await expect(portalSubmit(store, a.code, [{ key: gly.id, price: '19' }], { today })).rejects.toThrow(/closed/);
    await setRoundStatus(store, round.id, 'open');
    await expect(portalSubmit(store, a.code, [{ key: gly.id, price: '19' }], { today: '2027-02-01' })).rejects.toThrow(/closed/);
  });

  it('rejects bad and turned-off links', async () => {
    const { store, a } = await setup();
    await expect(portalView(store, 'short', { today })).rejects.toThrow(/isn’t right/);
    await expect(portalView(store, 'A'.repeat(24), { today })).rejects.toThrow(/turned off/);
    await turnOffLink(store, a.id);
    await expect(portalView(store, a.code, { today })).rejects.toThrow(/turned off/);
  });

  it('compares, awards one seller per line, and publishes awards to each vendor', async () => {
    const { store, a, b, gly, urea, round } = await setup();
    await portalSubmit(
      store,
      a.code,
      [
        { key: gly.id, price: '20', unit: 'gal' },
        { key: urea.id, price: '600', unit: 'ton' },
      ],
      { today },
    );
    await portalSubmit(store, b.code, [{ key: gly.id, price: '4.75', unit: 'qt' }], { today });
    await addManualQuote(store, { roundId: round.id, lineId: urea.id, seller: 'Phone Co', price: '0.32', unit: 'lb' });

    let cmp = await roundComparison(store, round.id);
    const glyRow = cmp.rows.find((r) => r.line.id === gly.id);
    expect(glyRow.offers.map((o) => o.seller)).toEqual(['River Supply', 'Valley Ag']); // 4.75/qt = 19/gal
    expect(glyRow.best.seller).toBe('River Supply');
    const ureaRow = cmp.rows.find((r) => r.line.id === urea.id);
    expect(ureaRow.best.seller).toBe('Valley Ag'); // 600/ton = 0.30/lb

    await awardQuote(store, glyRow.offers[1].id);
    await awardQuote(store, glyRow.offers[0].id); // switching the award un-awards the first
    await awardQuote(store, ureaRow.best.id);
    cmp = await roundComparison(store, round.id);
    expect(cmp.awardedCount).toBe(2);
    expect(cmp.rows.find((r) => r.line.id === gly.id).awarded.seller).toBe('River Supply');
    expect(cmp.rows.find((r) => r.line.id === gly.id).awardEst).toBe(14440); // 760 gal = 3040 qt x 4.75
    expect(cmp.rows.find((r) => r.line.id === urea.id).awardEst).toBe(9000); // 30000 lb = 15 ton x 600

    expect((await portalView(store, a.code, { today })).awards).toBeNull();
    await publishAwards(store, round.id, true);
    const va = await portalView(store, a.code, { today });
    expect(va.open).toBe(false);
    expect(va.awards).toEqual([
      { name: 'Urea 46-0-0', volume: 30000, unit: 'lb', price: 600, priceUnit: 'ton', discount: null, est: 9000 },
    ]);
    const rs = await portalView(store, b.code, { today });
    expect(rs.awards.map((x) => x.name)).toEqual(['Glyphosate 5.5']);

    const links = await listLinks(store, round.id);
    expect(links.map((l) => [l.seller, l.priced])).toEqual([
      ['River Supply', 1],
      ['Valley Ag', 2],
    ]);
    const csv = comparisonCsv(cmp);
    expect(csv.split('\n')[0]).toMatch(/^Class,Product,AI,Forecast,Commit/);
    expect(csv).toMatch(/River Supply/);
  });

  it('builds the invite email for the vendor’s own mail app', async () => {
    const { a, round } = await setup();
    const href = inviteMailto({ link: a, round, farmName: 'Test Farms', baseUrl: 'https://ops.test' });
    expect(href.startsWith('mailto:sales%40valley.test?subject=')).toBe(true);
    expect(decodeURIComponent(href)).toContain(`https://ops.test/bid/${a.code}`);
    expect(decodeURIComponent(href)).toContain('Hi Pat,');
  });
});
