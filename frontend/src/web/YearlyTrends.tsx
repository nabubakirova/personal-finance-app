import { useEffect, useState } from 'react';
import { loadTransactions } from './expenses';
import { yearlyReport } from './reports';
import { money } from './sample';

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function YearlyTrends({ householdId, ownerId, initialYear, revision = 0 }: {
  householdId: string;
  ownerId: string | null;
  initialYear: number;
  revision?: number;
}) {
  const [year, setYear] = useState(initialYear);
  const [result, setResult] = useState<{ year: number; report: ReturnType<typeof yearlyReport> }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setResult(undefined);
    setFailed(false);
    const dateYear = String(year).padStart(4, '0');
    loadTransactions(householdId, `${dateYear}-01-01`, `${dateYear}-12-31`, ownerId, request.signal)
      .then((rows) => { if (!request.signal.aborted) setResult({ year, report: yearlyReport(rows, year) }); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [householdId, ownerId, year, attempt, revision]);

  const report = result?.year === year ? result.report : undefined;
  // Keep all twelve rows mounted while loading so the page height stays stable.
  const displayed = report ?? yearlyReport([], year);
  const peak = Math.max(1, ...displayed.months.flatMap((month) => [month.incomeCents, month.expenseCents]));
  const amount = (cents: number) => report ? money(cents / 100) : '—';

  return <>
    <div className="trend-toolbar">
      <p className="budget-description">{ownerId ? 'Your recorded activity' : 'Household recorded activity'} for the full year.</p>
      <div className="month-picker" role="group" aria-label="Report year">
        <button type="button" aria-label="Previous report year" disabled={year <= 1} onClick={() => setYear(year - 1)}>‹</button>
        <span aria-live="polite">{year}</span>
        <button type="button" aria-label="Next report year" disabled={year >= 9999} onClick={() => setYear(year + 1)}>›</button>
      </div>
    </div>
    <div aria-busy={!report && !failed}>
        <dl className="trend-totals">
          <div><dt>Year income</dt><dd>{amount(displayed.incomeCents)}</dd></div>
          <div><dt>Year expenses</dt><dd>{amount(displayed.expenseCents)}</dd></div>
          <div><dt>Year net activity</dt><dd>{amount(displayed.netCents)}</dd></div>
        </dl>
        <div className="trend-status">
          {failed ? <><span role="alert">Could not load yearly trends.</span><button className="text-btn" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></>
            : <p className="budget-description" role="status">{!report ? 'Loading yearly trends…' : !report.months.some((month) => month.count) ? `No transactions recorded in ${year} for this view.` : ''}</p>}
        </div>
        <div className="trend-table-scroll" role="region" aria-label="Monthly income and expense trends" tabIndex={0}>
          <table className="trend-table">
            <caption>Monthly income, expenses, and net activity in USD for {year}</caption>
            <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">Net activity</th></tr></thead>
            <tbody>{displayed.months.map((month, index) => <tr key={month.month}>
              <th scope="row">{monthNames[index]}</th>
              <td><span>{amount(month.incomeCents)}</span><div aria-hidden="true" className="trend-bar income" style={{ width: `${month.incomeCents / peak * 100}%` }} /></td>
              <td><span>{amount(month.expenseCents)}</span><div aria-hidden="true" className="trend-bar expense" style={{ width: `${month.expenseCents / peak * 100}%` }} /></td>
              <td>{amount(month.netCents)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
  </>;
}
