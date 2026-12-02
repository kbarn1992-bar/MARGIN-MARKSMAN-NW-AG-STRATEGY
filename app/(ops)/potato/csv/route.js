import { requireOperator } from '../../../../lib/session.js';
import { db, farmToday } from '../../../../lib/runtime.js';
import { yardView } from '../../../../lib/potato/service.js';
import { formatRanges } from '../../../../lib/potato/math.js';
import { toCsv } from '../../../../lib/procurement/price-math.js';

export async function GET() {
  await requireOperator();
  const { sites, bays } = await yardView(db());
  const siteName = Object.fromEntries(sites.map(({ site }) => [site.id, site.name]));
  const rows = [
    ['Site', 'Bay', 'Fill date', 'Field', 'Variety', 'Customer', 'Pipes', 'Full pipes', 'Put in cwt', 'In storage cwt', 'Bay shrink %'],
  ];
  for (const { bay, lots, stats } of bays) {
    for (const lot of lots) {
      const s = stats.lots[lot.id];
      rows.push([
        siteName[bay.siteId] || '',
        bay.name,
        bay.fillDate,
        lot.name,
        lot.variety,
        lot.customer,
        formatRanges(lot.pipeRanges),
        `${s.pipesFull}/${s.pipeCount}`,
        Math.round(s.baseCwt),
        Math.round(s.currentCwt),
        stats.hasShrink ? (stats.shrinkPct * 100).toFixed(1) : '',
      ]);
    }
  }
  return new Response(toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="potato-storage-${farmToday()}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
