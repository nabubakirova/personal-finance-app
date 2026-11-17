import type { TransactionRow } from './expenses';

export function yearlyReport(rows: TransactionRow[], year: number) {
  const months = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    incomeCents: 0,
    expenseCents: 0,
    netCents: 0,
    count: 0,
  }));
  for (const row of rows) {
    if (Number(row.occurred_on.slice(0, 4)) !== year) continue;
    const month = months[Number(row.occurred_on.slice(5, 7)) - 1];
    if (!month) continue;
    if (row.kind === 'income') month.incomeCents += row.amount_cents;
    else month.expenseCents += row.amount_cents;
    month.netCents = month.incomeCents - month.expenseCents;
    month.count += 1;
  }
  const incomeCents = months.reduce((sum, month) => sum + month.incomeCents, 0);
  const expenseCents = months.reduce((sum, month) => sum + month.expenseCents, 0);
  return { months, incomeCents, expenseCents, netCents: incomeCents - expenseCents };
}

export function spendingReport(rows: TransactionRow[], group: 'category' | 'merchant') {
  const totals = new Map<string, { name: string; cents: number; count: number }>();
  let totalCents = 0;

  for (const row of rows) {
    if (row.kind !== 'expense') continue;
    const name = group === 'category'
      ? row.categories?.name ?? 'Uncategorized'
      : row.merchants?.name ?? 'No merchant';
    // Keep merchants distinct even when two records share a display name.
    const key = group === 'merchant' ? row.merchant_id ?? 'no-merchant' : name;
    const entry = totals.get(key) ?? { name, cents: 0, count: 0 };
    entry.cents += row.amount_cents;
    entry.count += 1;
    totals.set(key, entry);
    totalCents += row.amount_cents;
  }

  const entries = Array.from(totals, ([id, entry]) => ({
    id,
    ...entry,
    percent: totalCents ? entry.cents / totalCents * 100 : 0,
  })).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

  return { entries, totalCents };
}
