import { requireOperator } from '../../../../../../lib/session.js';
import { db } from '../../../../../../lib/runtime.js';
import { comparisonCsv, roundComparison } from '../../../../../../lib/procurement/bids.js';

export async function GET(_req, { params }) {
  await requireOperator();
  const { id } = await params;
  const cmp = await roundComparison(db(), id);
  const file = `${cmp.round.season}-${cmp.round.title}`.replace(/[^A-Za-z0-9-]+/g, '-').slice(0, 80);
  return new Response(comparisonCsv(cmp), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}.csv"` },
  });
}
