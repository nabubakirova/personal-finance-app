import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { AuthGate } from './src/web/AuthGate';
import type { WorkspaceAccount } from './src/web/AuthGate';
import { BalanceChart } from './src/web/BalanceChart';
import { loadTransactions } from './src/web/expenses';
import type { TransactionRow } from './src/web/expenses';
import { TransactionForm } from './src/web/TransactionForm';
import { TransferActivity } from './src/web/TransferActivity';
import { budgets, goals, investments, money, paymentCards, people, periods, roundedMoney } from './src/web/sample';
import type { Person, Transaction } from './src/web/sample';
import './src/web/dashboard.css';

const navigation = [
  ['Overview', '⌂'], ['Expenses', '↗'], ['Cards', '▤'], ['Income', '↙'], ['Investments', '⌁'], ['Goals', '◎'],
] as const;
type Screen = typeof navigation[number][0];
type Scope = 'Household' | 'Individual';
type SavedExpense = Transaction & { month: string };
const mobileTabs = navigation.filter(([name]) => name !== 'Income' && name !== 'Investments');

function loadDeviceExpenses(expenseKey: string): SavedExpense[] {
  try {
    const entries: unknown = JSON.parse(window.localStorage.getItem(expenseKey) ?? '[]');
    if (Array.isArray(entries)) return entries.filter((item) => item && typeof item.id === 'string' &&
      typeof item.merchant === 'string' && typeof item.mark === 'string' && typeof item.month === 'string' &&
      Number.isFinite(item.amount) && Number.isInteger(item.day) && item.day >= 1 && item.day <= 31 &&
      (item.person === 'You' || item.person === 'Partner') && budgets.some((budget) => budget.name === item.category));
  } catch {
    // Sample data remains available if browser storage is disabled.
  }
  return [];
}

function visualVars(color: string, progress = 0): CSSProperties {
  return { '--tint': color, '--progress': `${Math.min(progress, 100)}%` } as CSSProperties;
}

function Avatar({ person, label = false }: { person: Person; label?: boolean }) {
  return <span className="person" style={visualVars(people[person].color)}><span className="avatar" aria-hidden>{people[person].initials}</span>{label && person}</span>;
}

function Panel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`glass panel ${className}`}><div className="panel-head"><h2>{title}</h2>{action}</div>{children}</section>;
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><span aria-hidden>◇</span><strong>{title}</strong><p>{children}</p></div>;
}

function Gauge({ value, color, label, className = '' }: { value: number; color: string; label?: string; className?: string }) {
  return <div className={`gauge ${className}`} style={visualVars(color, value)} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

function Progress({ value, color }: { value: number; color: string }) {
  return <div className="progress" aria-hidden style={visualVars(color, value)}><span /></div>;
}

function CountUp({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      return;
    }
    let frame: number;
    const start = performance.now();
    function update(now: number) {
      const time = Math.min(1, (now - start) / 650);
      setDisplay(value * (1 - (1 - time) ** 3));
      if (time < 1) frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span aria-label={money(value)}><span aria-hidden>{money(display)}</span></span>;
}

function Transactions({ items, short, overview = false }: { items: Transaction[]; short: string; overview?: boolean }) {
  if (!items.length) return <Empty title="No transactions">There’s no activity to show for this view.</Empty>;
  return (
    <ul className="transactions-web">
      {items.map((item) => <li key={item.id} className="transaction-web" style={visualVars(people[item.person].color)}>
        <span className="merchant-mark" aria-hidden>{overview ? item.merchant.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase() : item.mark}</span>
        <div className="merchant"><strong>{item.merchant}</strong><span className="transaction-date">{short} {item.day}</span><span className="mobile-transaction-meta">{short} {item.day} · <span style={{ color: people[item.person].color }}>{item.person}</span></span></div>
        <div className="chips"><span className="chip">{item.category}</span>{item.status && <span className={`chip ${item.status.toLowerCase()}`}>{item.status}</span>}</div>
        <Avatar person={item.person} label />
        <strong className={`transaction-amount ${item.amount > 0 ? 'positive-amount' : ''}`}>{item.amount > 0 ? '+' : ''}{money(item.amount)}</strong>
      </li>)}
    </ul>
  );
}

function MonthlyTransactions({ householdId, ownerId, month, days, kind, children }: {
  householdId: string;
  ownerId: string | null;
  month: string;
  days: number;
  kind?: TransactionRow['kind'];
  children: (rows: TransactionRow[]) => ReactNode;
}) {
  const [rows, setRows] = useState<TransactionRow[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    loadTransactions(householdId, month + '-01', month + '-' + days, ownerId, request.signal, kind)
      .then((data) => { if (!request.signal.aborted) setRows(data); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [householdId, ownerId, month, days, kind, attempt]);

  if (failed) return <div className="empty">
    <p role="alert">Could not load transactions.</p>
    <button className="text-btn" type="button" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Try again</button>
  </div>;
  if (!rows) return <p role="status">Loading transactions…</p>;
  return children(rows);
}

function DatabaseTransactions({ rows, short }: { rows: TransactionRow[]; short: string }) {
  if (!rows.length) return <Empty title="No transactions">There are no transactions for this month and view.</Empty>;

  return <ul className="transactions-web">
    {rows.map((row) => (
      <li key={row.id} className="transaction-web">
        <span className="merchant-mark" aria-hidden>{row.kind === 'income' ? '↙' : '↗'}</span>
        <div className="merchant">
          <strong>{row.merchants?.name ?? row.accounts.name}</strong>
          <span className="transaction-date">{short} {Number(row.occurred_on.slice(8))}</span>
          <span className="mobile-transaction-meta">{short} {Number(row.occurred_on.slice(8))} · {row.accounts.name}</span>
        </div>
        <div className="chips"><span className="chip">{row.categories?.name ?? 'Uncategorized'}</span></div>
        <span className="desktop-expense-account">{row.accounts.name}</span>
        <strong className="transaction-amount">{money((row.kind === 'income' ? 1 : -1) * row.amount_cents / 100)}</strong>
      </li>
    ))}
  </ul>;
}

function FilteredExpenses({ rows, short }: { rows: TransactionRow[]; short: string }) {
  const [merchantId, setMerchantId] = useState('');
  const [accountId, setAccountId] = useState('');
  const withoutMerchant = 'no-merchant';

  // Use record IDs so accounts with the same name can be filtered separately.
  const accounts = new Map<string, string>();
  const merchants = new Map<string, string>();
  for (const row of rows) {
    accounts.set(row.account_id, row.accounts.name);
    if (row.merchant_id && row.merchants) merchants.set(row.merchant_id, row.merchants.name);
    if (!row.merchant_id) merchants.set(withoutMerchant, 'No merchant');
  }

  const visible = rows.filter((row) =>
    (!merchantId || (row.merchant_id ?? withoutMerchant) === merchantId)
    && (!accountId || row.account_id === accountId),
  );
  const total = visible.reduce((sum, row) => sum + row.amount_cents, 0);
  const hasFilters = Boolean(merchantId || accountId);

  return <>
    <div className="expense-filters" role="group" aria-label="Expense filters">
      <label>Merchant<select value={merchantId} onChange={(event) => setMerchantId(event.target.value)}>
        <option value="">All merchants</option>
        {[...merchants].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Account<select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
        <option value="">All accounts</option>
        {[...accounts].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {hasFilters && <button type="button" className="text-btn" onClick={() => { setMerchantId(''); setAccountId(''); }}>Clear filters</button>}
    </div>
    <p className="expense-filter-total" role="status">{hasFilters ? 'Matching expenses' : 'Total expenses'} <strong className="mono">{money(total / 100)}</strong></p>
    {hasFilters && !visible.length
      ? <Empty title="No matching expenses">Try a different merchant or account, or clear the filters.</Empty>
      : <DatabaseTransactions rows={visible} short={short} />}
  </>;
}

function OverviewActivity({ rows, period, person, onSeeExpenses }: {
  rows: TransactionRow[];
  period: typeof periods[number];
  person: Person;
  onSeeExpenses: () => void;
}) {
  const income = rows.reduce((total, row) => total + (row.kind === 'income' ? row.amount_cents : 0), 0) / 100;
  const expenses = rows.reduce((total, row) => total + (row.kind === 'expense' ? row.amount_cents : 0), 0) / 100;
  const categoryTotals = new Map<string, number>();
  for (const row of rows) {
    if (row.kind === 'expense') {
      const category = row.categories?.name ?? 'Uncategorized';
      categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + row.amount_cents);
    }
  }
  const spending = Array.from(categoryTotals, ([name, cents]) => ({ name, amount: cents / 100 }))
    .sort((a, b) => b.amount - a.amount);
  const items = rows.map((row) => ({
    day: Number(row.occurred_on.slice(8)),
    amount: (row.kind === 'income' ? 1 : -1) * row.amount_cents / 100,
  }));
  const through = Math.max(period.through, ...items.map((item) => item.day));

  return <>
    <section className="glass hero-web">
      <div className="hero-copy">
        <h2>Net activity this month</h2>
        <div className="hero-number"><CountUp value={income - expenses} /></div>
      </div>
      <dl className="hero-metrics">
        <div><dt>Income</dt><dd>{money(income)}</dd></div>
        <div><dt>Expenses</dt><dd>{money(expenses)}</dd></div>
      </dl>
    </section>
    {rows.length > 0 && <div className="dashboard-grid">
      <Panel title="Monthly net activity over time">
        <p className="net-chart-description">Income minus expenses since the start of the month, in USD.</p>
        <BalanceChart items={items} short={period.short} days={period.days} through={through} />
      </Panel>
      <Panel title="Spending by category">
        {spending.length ? <div className="spending-web">{spending.map((item) => <div key={item.name}>
          <div className="spend-top"><strong>{item.name}</strong><span>{money(item.amount)}</span></div>
          <Progress value={item.amount / expenses * 100} color={people[person].color} />
        </div>)}</div> : <Empty title="No expenses">There are no expenses in this view.</Empty>}
      </Panel>
    </div>}
    <Panel title="Recent transactions" className="overview-transactions" action={<button type="button" className="text-btn" onClick={onSeeExpenses}>See expenses →</button>}>
      <DatabaseTransactions rows={rows.slice(0, 5)} short={period.short} />
    </Panel>
  </>;
}

function Savings({ scope, person }: { scope: Scope; person: Person }) {
  return <div className="savings-list">{goals.filter((goal) => scope === 'Household' || goal.person === person).map((goal) => {
    const color = people[goal.person].color;
    const percent = Math.round(goal.saved / goal.target * 100);
    return <div className="saving" key={goal.name}><div className="saving-ring"><Gauge value={percent} color={color} label={`${percent}% saved`} /><span>{percent}%</span></div><div><strong>{goal.name}</strong><p>{money(goal.saved)} <span>of {roundedMoney(goal.target)}</span></p></div><Avatar person={goal.person} /></div>;
  })}</div>;
}

function Cards({ scope, person }: { scope: Scope; person: Person }) {
  const visible = paymentCards.filter((card) => scope === 'Household' || card.person === person);
  return <div className="card-web-list multi">{visible.map((card) => <div key={card.last} className="card-item">
    <div className="card-visual" style={visualVars(people[card.person].color)}>
      <div><strong>{card.name}</strong><Avatar person={card.person} /></div>
      <span className="card-chip" aria-hidden>▤</span>
      <div><span>•••• {card.last}</span><strong>VISA</strong></div>
    </div>
    <div className="limit-text"><span>Spending limit</span><strong>{money(card.spent)} / {roundedMoney(card.limit)}</strong></div>
    <Progress value={card.spent / card.limit * 100} color={people[card.person].color} />
  </div>)}</div>;
}

export default function App() {
  return <AuthGate>{(account) => <WebDashboard account={account} />}</AuthGate>;
}

function WebDashboard({ account }: { account: WorkspaceAccount }) {
  // The sample transactions still use the two fixture names.
  const person: Person = account.displayName === 'Partner' ? 'Partner' : 'You';
  const expenseKey = `our-finance-expenses-v2:${account.userId}`;
  const [screen, setScreen] = useState<Screen>('Overview');
  const [scope, setScope] = useState<Scope>(account.household ? 'Household' : 'Individual');
  const [month, setMonth] = useState(1);
  const [collapsed, setCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [popover, setPopover] = useState<'notifications' | 'profile'>();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [unread, setUnread] = useState(true);
  const [savedExpenses, setSavedExpenses] = useState(() => loadDeviceExpenses(expenseKey));
  const [announcement, setAnnouncement] = useState('');
  const [transactionKind, setTransactionKind] = useState<TransactionRow['kind'] | null>(null);
  const [transactionRevision, setTransactionRevision] = useState(0);
  const moreDialog = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const period = periods[month];
  const localItems = savedExpenses.filter((item) => item.month === period.name);
  const items = [...localItems, ...period.transactions].filter((item) => scope === 'Household' || item.person === person).sort((a, b) => b.day - a.day);
  const search = query.trim().toLowerCase();
  const searchPages = navigation.filter(([name]) => name.toLowerCase().includes(search));
  const searchItems = search ? items.filter((item) => `${item.merchant} ${item.category} ${item.person}`.toLowerCase().includes(search)).slice(0, 5) : [];

  useEffect(() => {
    const timer = window.setTimeout(() => setLoading(false), 320);
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === 'Escape') setPopover(undefined);
    }
    window.addEventListener('keydown', shortcut);
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', shortcut); };
  }, []);

  useEffect(() => {
    if (searchOpen && !dialog.current?.open) dialog.current?.showModal();
  }, [searchOpen]);

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(''), 3600);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key === expenseKey || event.key === null) setSavedExpenses(loadDeviceExpenses(expenseKey));
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [expenseKey]);

  function navigate(next: Screen) {
    setScreen(next);
    setPopover(undefined);
    dialog.current?.close();
    moreDialog.current?.close();
    main.current?.scrollIntoView({ block: 'start' });
  }

  function transactionSaved(kind: TransactionRow['kind']) {
    setTransactionRevision((value) => value + 1);
    setAnnouncement(kind === 'income' ? 'Income saved.' : 'Expense saved.');
    navigate(kind === 'income' ? 'Income' : 'Expenses');
  }

  return (
    <div className={`fintech ${collapsed ? 'collapsed' : ''}`}>
      <aside className="sidebar-web">
        <div className="brand-web"><span aria-hidden>◈</span><strong>Our Finance</strong></div>
        <nav aria-label="Main navigation">{navigation.map(([name, icon]) => <button key={name} className={screen === name ? 'active' : ''} type="button" aria-current={screen === name ? 'page' : undefined} aria-label={name} title={name} onClick={() => navigate(name)}><span aria-hidden>{icon}</span><span>{name}</span></button>)}</nav>
        <button className="collapse-btn" type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}><span aria-hidden>{collapsed ? '»' : '«'}</span><span>Collapse</span></button>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="mobile-brand"><span aria-hidden>◈</span> Our Finance</div>
          <button type="button" className="search-button" aria-label="Search" onClick={() => setSearchOpen(true)}><span aria-hidden>⌕</span><span>Search anything</span><kbd>⌘ K</kbd></button>
          <div className="top-tools">
            <div className="month-picker">
              <button type="button" aria-label="Previous month" disabled={month === 0} onClick={() => setMonth(month - 1)}>‹</button>
              <span aria-live="polite"><span className="month-long">{period.name}</span><span className="month-short">{period.short} 2026</span></span>
              <button type="button" aria-label="Next month" disabled={month === periods.length - 1} onClick={() => setMonth(month + 1)}>›</button>
            </div>
            <button className="top-icon" type="button" aria-label="Notifications" aria-expanded={popover === 'notifications'} onClick={() => { setPopover(popover === 'notifications' ? undefined : 'notifications'); setUnread(false); }}><span className="bell" aria-hidden />{unread && <i />}</button>
            <button className="profile-button" type="button" aria-label="Profile" aria-expanded={popover === 'profile'} onClick={() => setPopover(popover === 'profile' ? undefined : 'profile')}><Avatar person={person} /></button>
          </div>
          {popover && <section className="top-popover glass" aria-label={popover === 'profile' ? 'Profile' : 'Notifications'}>
            {popover === 'profile' ? <>
              <h2>{account.displayName}</h2>
              <p className="account-household">{account.household ?? 'No household yet'}</p>
              {signOutError && <p role="alert">{signOutError}</p>}
              <button className="account-signout" type="button" disabled={signingOut} onClick={async () => {
                setSigningOut(true);
                setSignOutError(await account.signOut());
                setSigningOut(false);
              }}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
            </> : <><h2>Notifications</h2><p><strong>Chase Sapphire payment</strong><br />Your sample payment is due Nov 22.</p></>}
          </section>}
        </header>

        <main ref={main} className={`dashboard-main ${screen === 'Overview' ? 'overview-view' : ''}`}>
          <div className="page-head"><div>
            {screen === 'Overview' ? <>
              <h1>{scope === 'Household' ? account.household : 'Your view'}</h1>
              <p className="eyebrow">Overview</p>
            </> : <><p className="eyebrow">Sample workspace</p><h1>{screen}</h1></>}
          </div>
            {account.household && <div className="scope" aria-label="Finance view">{(['Household', 'Individual'] as const).map((name) => <button type="button" key={name} aria-pressed={scope === name} onClick={() => setScope(name)}>{name}</button>)}</div>}
          </div>
          {loading ? <div className="skeleton-layout" aria-busy="true" aria-label="Loading dashboard"><div /><div /><div /></div> : (
            <>
              {screen === 'Overview' && (account.householdId ? <MonthlyTransactions
                key={period.month + scope + transactionRevision}
                householdId={account.householdId}
                ownerId={scope === 'Individual' ? account.userId : null}
                month={period.month}
                days={period.days}
              >{(rows) => <OverviewActivity rows={rows} period={period} person={person} onSeeExpenses={() => navigate('Expenses')} />}
              </MonthlyTransactions> : <Panel title="Monthly activity"><Empty title="No household">Join a household to see its transactions.</Empty></Panel>)}
              {screen === 'Overview' && <div className="dashboard-grid equal">
                <Panel title="Sample savings goals" action={<button type="button" className="text-btn" onClick={() => navigate('Goals')}>View goals →</button>}><Savings scope={scope} person={person} /></Panel>
                <Panel title="Sample payment cards" action={<button type="button" className="text-btn" onClick={() => navigate('Cards')}>View cards →</button>}><Cards scope={scope} person={person} /></Panel>
              </div>}
              {screen === 'Expenses' && <>
                <Panel title="Expense activity" action={account.householdId && <button type="button" className="text-btn" onClick={() => setTransactionKind('expense')}>Add expense</button>}>
                  {account.householdId ? <MonthlyTransactions
                    key={period.month + scope + transactionRevision}
                    householdId={account.householdId}
                    ownerId={scope === 'Individual' ? account.userId : null}
                    month={period.month}
                    days={period.days}
                    kind="expense"
                  >{(rows) => <FilteredExpenses rows={rows} short={period.short} />}</MonthlyTransactions> : <Empty title="No household">Join a household to see its expenses.</Empty>}
                </Panel>
                {localItems.some((item) => scope === 'Household' || item.person === person) && (
                  <Panel title="Expenses saved on this device">
                    <Transactions items={localItems.filter((item) => scope === 'Household' || item.person === person)} short={period.short} />
                  </Panel>
                )}
              </>}
              {screen === 'Income' && <Panel title="Income activity" action={account.householdId && <button type="button" className="text-btn" onClick={() => setTransactionKind('income')}>Add income</button>}>
                {account.householdId ? <MonthlyTransactions
                  key={period.month + scope + transactionRevision}
                  householdId={account.householdId}
                  ownerId={scope === 'Individual' ? account.userId : null}
                  month={period.month}
                  days={period.days}
                  kind="income"
                >{(rows) => <>
                  <p>Total income <strong className="mono">{money(rows.reduce((total, row) => total + row.amount_cents, 0) / 100)}</strong></p>
                  <DatabaseTransactions rows={rows} short={period.short} />
                </>}</MonthlyTransactions> : <Empty title="No household">Join a household to see its income.</Empty>}
              </Panel>}
              {screen === 'Cards' && <Panel title="Payment cards"><Cards scope={scope} person={person} /></Panel>}
              {(screen === 'Expenses' || screen === 'Cards') && account.householdId && <TransferActivity
                key={account.householdId + period.month}
                householdId={account.householdId}
                userId={account.userId}
                individual={scope === 'Individual'}
                firstDay={period.month + '-01'}
                lastDay={period.month + '-' + period.days}
                defaultDay={period.month + '-' + String(period.through || 1).padStart(2, '0')}
              />}
              {screen === 'Goals' && <Panel title="Savings goals"><Savings scope={scope} person={person} /></Panel>}
              {screen === 'Investments' && <Panel title="Holdings"><ul className="investment-list">{investments.filter((item) => scope === 'Household' || item.person === person).map((item) => <li key={item.ticker}><div><strong>{item.ticker}</strong><span>{item.name}</span></div><Avatar person={item.person} label /><strong className="mono">{money(item.value)}</strong></li>)}</ul></Panel>}
            </>
          )}
        </main>
      </div>

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        {mobileTabs.map(([name, icon]) => <button key={name} type="button" aria-current={screen === name ? 'page' : undefined} onClick={() => navigate(name)}><span aria-hidden>{icon}</span>{name}</button>)}
        <button type="button" aria-current={screen === 'Income' || screen === 'Investments' ? 'page' : undefined} aria-haspopup="dialog" onClick={() => moreDialog.current?.showModal()}><span aria-hidden>···</span>More</button>
      </nav>
      {account.householdId && <button className="expense-fab" type="button" aria-label={screen === 'Income' ? 'Add income' : 'Add expense'} aria-haspopup="dialog" onClick={() => setTransactionKind(screen === 'Income' ? 'income' : 'expense')}>+</button>}
      <span className={announcement ? 'expense-confirmation' : 'sr-status'} role="status">{announcement}</span>
      {transactionKind && account.householdId && <TransactionForm
        kind={transactionKind}
        householdId={account.householdId}
        ownerId={account.userId}
        firstDay={period.month + '-01'}
        lastDay={period.month + '-' + period.days}
        defaultDay={period.month + '-' + String(period.through || 1).padStart(2, '0')}
        onSaved={() => transactionSaved(transactionKind)}
        onClose={() => setTransactionKind(null)}
      />}
      <dialog ref={moreDialog} className="glass mobile-dialog more-dialog" aria-labelledby="more-title">
        <div className="dialog-heading"><h2 id="more-title">More</h2><button type="button" aria-label="Close more" onClick={() => moreDialog.current?.close()}>×</button></div>
        <button type="button" onClick={() => navigate('Income')}>Income</button>
        <button type="button" onClick={() => navigate('Investments')}>Investments</button>
      </dialog>

      <dialog ref={dialog} className="search-dialog glass" aria-label="Search Our Finance" onClose={() => { setSearchOpen(false); setQuery(''); }}>
        <div className="search-input-row"><span aria-hidden>⌕</span><input autoFocus aria-label="Search pages and transactions" placeholder="Search pages and transactions" value={query} onChange={(event) => setQuery(event.target.value)} /><button type="button" onClick={() => dialog.current?.close()} aria-label="Close search">Esc</button></div>
        <div className="search-results">
          {searchPages.map(([name, icon]) => <button key={name} type="button" onClick={() => navigate(name)}><span aria-hidden>{icon}</span>{name}</button>)}
          {searchItems.map((item) => <button key={item.id} type="button" onClick={() => navigate(item.amount > 0 ? 'Income' : 'Expenses')}><Avatar person={item.person} />{item.merchant}<span className="mono search-amount">{money(item.amount)}</span></button>)}
          {!searchPages.length && !searchItems.length && <Empty title="No results">Try a page name, merchant, or category.</Empty>}
        </div>
      </dialog>
    </div>
  );
}
