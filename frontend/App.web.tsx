import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { MfaEnrollmentDialog } from './src/web/MfaEnrollmentDialog';
import { localMfaEnrollment, supabase } from './src/web/supabase';
import { EditProfileDialog } from './src/web/EditProfileDialog';
import { ChangePasswordDialog } from './src/web/ChangePasswordDialog';
import { AuthGate } from './src/web/AuthGate';
import type { WorkspaceAccount } from './src/web/AuthGate';
import { BalanceChart } from './src/web/BalanceChart';
import { loadTransactions } from './src/web/expenses';
import type { TransactionRow } from './src/web/expenses';
import { TransactionForm } from './src/web/TransactionForm';
import { TransferActivity } from './src/web/TransferActivity';
import { spendingReport } from './src/web/reports';
import { MonthlyBudgets } from './src/web/MonthlyBudgets';
import { SavingsGoals } from './src/web/SavingsGoals';
import { YearlyTrends } from './src/web/YearlyTrends';
import { Icon } from './src/web/Icon';
import { ExpenseCategoryForm } from './src/web/ExpenseCategoryForm';
import { MerchantMark } from './src/web/MerchantMark';
import { ManualCardForm } from './src/web/ManualCardForm';
import { PaymentCards } from './src/web/PaymentCards';
import { BankConnections } from './src/web/BankConnections';
import { budgets, investments, money, people, periods } from './src/web/sample';
import type { Person, Transaction } from './src/web/sample';
import './src/web/dashboard.css';

const navigation = [
  ['Overview', '⌂'], ['Expenses', '↗'], ['Cards', '▤'], ['Income', '↙'], ['Investments', '⌁'], ['Goals', '◎'],
] as const;
type Screen = typeof navigation[number][0];
type Appearance = 'system' | 'light' | 'dark';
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

function Transactions({ items, short }: { items: Transaction[]; short: string }) {
  if (!items.length) return <Empty title="No transactions">There’s no activity to show for this view.</Empty>;
  return (
    <ul className="transactions-web">
      {items.map((item) => <li key={item.id} className="transaction-web" style={visualVars(people[item.person].color)}>
        <MerchantMark name={item.merchant} kind={item.amount > 0 ? 'income' : 'expense'} />
        <div className="merchant"><strong>{item.merchant}</strong><span className="transaction-date">{short} {item.day}</span><span className="mobile-transaction-meta">{short} {item.day} · <span style={{ color: people[item.person].color }}>{item.person}</span></span></div>
        <div className="chips"><span className="chip">{item.category}</span>{item.status && <span className={`chip ${item.status.toLowerCase()}`}>{item.status}</span>}</div>
        <Avatar person={item.person} label />
        <strong className={`transaction-amount ${item.amount > 0 ? 'positive-amount' : ''}`}>{item.amount > 0 ? '+' : ''}{money(item.amount)}</strong>
      </li>)}
    </ul>
  );
}

function MonthlyTransactions({ householdId, ownerId, month, days, kind, revision = 0, children }: {
  householdId: string;
  ownerId: string | null;
  month: string;
  days: number;
  kind?: TransactionRow['kind'];
  revision?: number;
  children: (rows: TransactionRow[]) => ReactNode;
}) {
  const [rows, setRows] = useState<TransactionRow[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setFailed(false);
    loadTransactions(householdId, month + '-01', month + '-' + days, ownerId, request.signal, kind)
      .then((data) => { if (!request.signal.aborted) setRows(data); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [householdId, ownerId, month, days, kind, attempt, revision]);

  const errorNotice = failed && <div className="empty">
    <p role="alert">Could not load transactions.</p>
    <button className="text-btn" type="button" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Try again</button>
  </div>;
  if (!rows) return errorNotice || <p role="status">Loading transactions…</p>;
  return <>{errorNotice}{children(rows)}</>;
}

function DatabaseTransactions({ rows, short, onCategorize, userId }: { rows: TransactionRow[]; short: string; onCategorize?: (row: TransactionRow) => void; userId?: string }) {
  if (!rows.length) return <Empty title="No transactions">There are no transactions for this month and view.</Empty>;

  return <ul className="transactions-web">
    {rows.map((row) => (
      <li key={row.id} className="transaction-web">
        <MerchantMark name={row.merchants?.name ?? null} kind={row.kind} />
        <div className="merchant">
          <strong>{row.merchants?.name ?? row.accounts.name}</strong>
          <span className="transaction-date">{short} {Number(row.occurred_on.slice(8))}</span>
          <span className="mobile-transaction-meta">{short} {Number(row.occurred_on.slice(8))} · {row.accounts.name}</span>
          {onCategorize && row.category_id === null && row.accounts.owner_profile_id === userId && <button type="button" className="text-btn categorize-btn" onClick={() => onCategorize(row)}>Assign category</button>}
        </div>
        <div className="chips"><span className="chip">{row.categories?.name ?? 'Uncategorized'}</span></div>
        <span className="desktop-expense-account">{row.accounts.name}</span>
        <strong className="transaction-amount">{money((row.kind === 'income' ? 1 : -1) * row.amount_cents / 100)}</strong>
      </li>
    ))}
  </ul>;
}

function FilteredExpenses({ rows, short, uncategorized, onUncategorizedChange, householdId, userId, onSaved }: {
  rows: TransactionRow[]; short: string; uncategorized: boolean; onUncategorizedChange: (value: boolean) => void;
  householdId: string; userId: string; onSaved: () => void;
}) {
  const [merchantId, setMerchantId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [editing, setEditing] = useState<TransactionRow | null>(null);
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
  ).filter((row) => !uncategorized || row.category_id === null);
  const total = visible.reduce((sum, row) => sum + row.amount_cents, 0);
  const hasFilters = Boolean(merchantId || accountId || uncategorized);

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
      <label className="filter-check"><input type="checkbox" checked={uncategorized} onChange={(event) => onUncategorizedChange(event.target.checked)} />Uncategorized only</label>
      {hasFilters && <button type="button" className="text-btn" onClick={() => { setMerchantId(''); setAccountId(''); onUncategorizedChange(false); }}>Clear filters</button>}
    </div>
    <p className="expense-filter-total" role="status">{hasFilters ? 'Matching expenses' : 'Total expenses'} <strong className="mono">{money(total / 100)}</strong></p>
    {editing && <ExpenseCategoryForm key={editing.id} householdId={householdId} row={editing} onSaved={() => { setEditing(null); onSaved(); }} onClose={() => setEditing(null)} />}
    {hasFilters && !visible.length
      ? <Empty title="No matching expenses">Try a different merchant or account, or clear the filters.</Empty>
      : <DatabaseTransactions rows={visible} short={short} onCategorize={setEditing} userId={userId} />}
  </>;
}

function SpendingReport({ rows, group, color, onUncategorized }: {
  rows: TransactionRow[];
  group: 'category' | 'merchant';
  color: string;
  onUncategorized?: () => void;
}) {
  const report = spendingReport(rows, group);
  if (!report.entries.length) return <Empty title="No expenses">There are no expenses for this month and view.</Empty>;

  return <>
    <p className="report-total">Total spent <strong className="mono">{money(report.totalCents / 100)}</strong></p>
    <ul className="spending-web report-list spending-report-list">
      {report.entries.map((entry) => <li key={entry.id}>
        <div className="spend-top">{group === 'category' && entry.name === 'Uncategorized' && onUncategorized
          ? <button type="button" className="report-category-link" onClick={onUncategorized}>Uncategorized <span aria-hidden>→</span></button>
          : group === 'merchant' ? <span className="report-merchant-label"><MerchantMark name={entry.id === 'no-merchant' ? null : entry.name} /><strong>{entry.name}</strong></span>
          : <strong>{entry.name}</strong>}<strong className="mono">{money(entry.cents / 100)}</strong></div>
        <Progress value={entry.percent} color={color} />
        <div className="report-detail"><span>{entry.count} {entry.count === 1 ? 'expense' : 'expenses'}</span><span>{entry.percent.toFixed(1)}% of spending</span></div>
      </li>)}
    </ul>
  </>;
}

function MonthlyComparison({ householdId, ownerId, month, netCents, revision }: { householdId: string; ownerId: string | null; month: string; netCents: number; revision: number }) {
  const [previous, setPrevious] = useState<{ net: number; label: string }>();
  useEffect(() => {
    const request = new AbortController();
    const [year, monthNumber] = month.split('-').map(Number);
    const first = new Date(Date.UTC(year, monthNumber - 2, 1));
    const last = new Date(Date.UTC(year, monthNumber - 1, 0));
    setPrevious(undefined);
    loadTransactions(householdId, first.toISOString().slice(0, 10), last.toISOString().slice(0, 10), ownerId, request.signal)
      .then((rows) => {
        if (!request.signal.aborted && rows.length) setPrevious({
          net: rows.reduce((total, row) => total + (row.kind === 'income' ? row.amount_cents : -row.amount_cents), 0),
          label: first.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
        });
      }).catch(() => { /* The current month's summary remains usable if comparison loading fails. */ });
    return () => request.abort();
  }, [householdId, ownerId, month, revision]);
  if (!previous) return null;
  const difference = netCents - previous.net;
  return <p className="hero-explanation">{difference === 0 ? `Same net activity as ${previous.label}.` : `Net activity ${difference > 0 ? 'increased' : 'decreased'} by ${money(Math.abs(difference) / 100)} vs ${previous.label}.`}</p>;
}

function OverviewActivity({ rows, period, person, householdId, ownerId, revision, onSeeExpenses, onUncategorized }: {
  rows: TransactionRow[];
  period: typeof periods[number];
  person: Person;
  householdId: string;
  ownerId: string | null;
  revision: number;
  onSeeExpenses: () => void;
  onUncategorized: () => void;
}) {
  const income = rows.reduce((total, row) => total + (row.kind === 'income' ? row.amount_cents : 0), 0) / 100;
  const expenses = rows.reduce((total, row) => total + (row.kind === 'expense' ? row.amount_cents : 0), 0) / 100;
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
        <p className="hero-explanation">{expenses > income ? `Expenses exceeded income by ${money(expenses - income)}.` : income > expenses ? `Income exceeded expenses by ${money(income - expenses)}.` : 'Income and expenses are balanced.'}</p>
        <MonthlyComparison householdId={householdId} ownerId={ownerId} month={period.month} netCents={Math.round((income - expenses) * 100)} revision={revision} />
      </div>
      <dl className="hero-metrics">
        <div><dt>Income</dt><dd>{money(income)}</dd></div>
        <div><dt>Expenses</dt><dd>{money(expenses)}</dd></div>
      </dl>
    </section>
    {rows.length > 0 && <Panel title="Monthly cash flow" action={<details className="chart-info"><summary aria-label="About monthly cash flow">i</summary><p>Income minus expenses since the start of the month, in USD.</p></details>}>
      <BalanceChart items={items} short={period.short} days={period.days} through={through} />
    </Panel>}
    <div className="dashboard-grid equal">
      <Panel title="Spending by category">
        <SpendingReport rows={rows} group="category" color={people[person].color} onUncategorized={onUncategorized} />
      </Panel>
      <Panel title="Spending by merchant">
        <SpendingReport rows={rows} group="merchant" color={people[person].color} />
      </Panel>
    </div>
    <Panel title="Monthly budgets">
      <MonthlyBudgets householdId={householdId} ownerId={ownerId} month={period.month} rows={rows} />
    </Panel>
    <Panel title="Recent transactions" className="overview-transactions" action={<button type="button" className="text-btn" onClick={onSeeExpenses}>See expenses →</button>}>
      <DatabaseTransactions rows={rows.slice(0, 5)} short={period.short} />
    </Panel>
  </>;
}

export default function App() {
  const [removedFor, setRemovedFor] = useState<string>();
  useEffect(() => {
    if (!removedFor) return;
    const timer = window.setTimeout(() => setRemovedFor(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [removedFor]);
  const [appearanceChoice, setAppearanceChoice] = useState<Appearance>(() => {
    try {
      const saved = window.localStorage.getItem('our-finance-appearance');
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch { return 'system'; }
  });
  useEffect(() => {
    const appearance = window.matchMedia('(prefers-color-scheme: light)');
    function updateTheme() {
      const light = appearanceChoice === 'light' || (appearanceChoice === 'system' && appearance.matches);
      document.documentElement.dataset.theme = light ? 'day' : 'night';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#F3F6FC' : '#0B1020');
    }
    updateTheme();
    try { window.localStorage.setItem('our-finance-appearance', appearanceChoice); }
    catch { /* Appearance still works when storage is unavailable. */ }
    appearance.addEventListener('change', updateTheme);
    return () => appearance.removeEventListener('change', updateTheme);
  }, [appearanceChoice]);
  return <AuthGate>{(account) => <WebDashboard account={account} appearanceChoice={appearanceChoice}
    onAppearanceChange={setAppearanceChoice} onRemoved={() => setRemovedFor(account.userId)}
    removed={removedFor === account.userId} />}</AuthGate>;
}

function WebDashboard({ account, appearanceChoice, onAppearanceChange, removed, onRemoved }: {
  removed: boolean;
  onRemoved: () => void;
  account: WorkspaceAccount;
  appearanceChoice: Appearance;
  onAppearanceChange: (value: Appearance) => void;
}) {
  // The sample transactions still use the two fixture names.
  const person: Person = account.displayName === 'Partner' ? 'Partner' : 'You';
  const expenseKey = `our-finance-expenses-v2:${account.userId}`;
  const [screen, setScreen] = useState<Screen>('Overview');
  const [month, setMonth] = useState(1);
  const [collapsed, setCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [popover, setPopover] = useState<'notifications' | 'profile' | 'appearance'>();
  const [enrolling, setEnrolling] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const signOutDialog = useRef<HTMLDialogElement>(null);
  const [signingOut, setSigningOut] = useState<'local' | 'global' | null>(null);
  const [signOutError, setSignOutError] = useState<{ scope: 'local' | 'global'; message: string } | null>(null);

  const [unread, setUnread] = useState(true);
  const [savedExpenses, setSavedExpenses] = useState(() => loadDeviceExpenses(expenseKey));
  const [announcement, setAnnouncement] = useState('');
  const [transactionKind, setTransactionKind] = useState<TransactionRow['kind'] | null>(null);
  const [transactionRevision, setTransactionRevision] = useState(0);
  const [uncategorizedOnly, setUncategorizedOnly] = useState(false);
  const transactionDialog = useRef<HTMLDialogElement>(null);
  const moreDialog = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const period = periods[month];
  const localItems = savedExpenses.filter((item) => item.month === period.name);
  const items = [...localItems].sort((a, b) => b.day - a.day);
  const search = query.trim().toLowerCase();
  const searchPages = navigation.filter(([name]) => name.toLowerCase().includes(search));
  const searchItems = search ? items.filter((item) => `${item.merchant} ${item.category} ${item.person}`.toLowerCase().includes(search)).slice(0, 5) : [];

  async function requestSignOut(scope: 'local' | 'global') {
    if (signingOut) return;
    setSigningOut(scope);
    setSignOutError(null);
    const message = await account.signOut(scope);
    if (message) setSignOutError({ scope, message });
    setSigningOut(null);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setLoading(false), 320);
    function shortcut(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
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
    setUncategorizedOnly(false);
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
        <div className="brand-web"><img className="owl-logo" src="./icons/owl-logo.png" alt="" /><strong>Our Finance</strong></div>
        <nav aria-label="Main navigation">{navigation.map(([name]) => <button key={name} className={screen === name ? 'active' : ''} type="button" aria-current={screen === name ? 'page' : undefined} aria-label={name} title={name} onClick={() => navigate(name)}><span aria-hidden><Icon name={name} /></span><span>{name}</span></button>)}</nav>
        <button className="collapse-btn" type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}><span aria-hidden>{collapsed ? '»' : '«'}</span><span>Collapse</span></button>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="mobile-brand"><img className="owl-logo" src="./icons/owl-logo.png" alt="" /> Our Finance</div>
          <button type="button" className="search-button" aria-label="Search" onClick={() => setSearchOpen(true)}><span aria-hidden>⌕</span><span>Search anything</span><kbd>⌘ K</kbd></button>
          <div className="top-tools">
            <div className="month-picker">
              <button type="button" aria-label="Previous month" disabled={month === 0} onClick={() => setMonth(month - 1)}>‹</button>
              <span aria-live="polite"><span className="month-long">{period.name}</span><span className="month-short">{period.short} 2026</span></span>
              <button type="button" aria-label="Next month" disabled={month === periods.length - 1} onClick={() => setMonth(month + 1)}>›</button>
            </div>
            <button className="top-icon appearance-toggle" type="button" aria-label="Appearance" title="Appearance" aria-expanded={popover === 'appearance'} aria-controls="appearance-options" onClick={() => setPopover(popover === 'appearance' ? undefined : 'appearance')}><Icon name="Appearance" /></button>
            <button className="top-icon" type="button" aria-label="Notifications" aria-expanded={popover === 'notifications'} onClick={() => { setPopover(popover === 'notifications' ? undefined : 'notifications'); setUnread(false); }}><span className="bell" aria-hidden />{unread && <i />}</button>
            <button className="profile-button" type="button" aria-label="Profile" aria-expanded={popover === 'profile'} onClick={() => setPopover(popover === 'profile' ? undefined : 'profile')}><Avatar person={person} /></button>
          </div>
          {popover && <section className="top-popover glass" aria-label={popover === 'appearance' ? 'Appearance' : popover === 'profile' ? 'Profile' : 'Notifications'}>
            {popover === 'appearance' ? <>
              <h2>Appearance</h2>
              <div className="appearance-options" id="appearance-options" role="group" aria-label="Choose appearance">
                {([['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={appearanceChoice === value} onClick={() => onAppearanceChange(value)}>{label}</button>)}
              </div>
              <p>Automatic follows your device’s appearance.</p>
            </> : popover === 'profile' ? <>
              <h2>{account.displayName}</h2>
              <button className="account-signout" type="button" aria-haspopup="dialog" disabled={!!signingOut}
                onClick={() => setEditingProfile(true)}>Edit profile</button>
              {localMfaEnrollment && supabase &&
                <button className="account-signout" type="button" aria-haspopup="dialog" disabled={!!signingOut}
                  onClick={() => setEnrolling(true)}>Two-factor authentication</button>}
              {process.env.EXPO_PUBLIC_ENABLE_CHANGE_PASSWORD === 'true' &&
                <button className="account-signout" type="button" aria-haspopup="dialog" disabled={!!signingOut}
                  onClick={() => setChangingPassword(true)}>Change password</button>}
              {signOutError?.scope === 'local' && <p role="alert">{signOutError.message}</p>}
              <button className="account-signout" type="button" disabled={!!signingOut}
                onClick={() => requestSignOut('local')}>{signingOut === 'local' ? 'Signing out…' : 'Sign out'}</button>
              <button className="account-signout" type="button" aria-haspopup="dialog" disabled={!!signingOut}
                onClick={() => { setSignOutError(null); signOutDialog.current?.showModal(); }}>Sign out from all devices</button>
            </> : <><h2>Notifications</h2><p><strong>Chase Sapphire payment</strong><br />Your sample payment is due Nov 22.</p></>}
          </section>}
        </header>

        <main ref={main} className={`dashboard-main ${screen === 'Overview' ? 'overview-view' : ''}`}>
          <div className="page-head"><div>
            {screen === 'Overview' ? <>
              <h1>{account.displayName}’s dashboard</h1>
              <p className="eyebrow">Overview</p>
            </> : <h1>{screen}</h1>}
          </div>
            <div className="page-actions">
              {account.householdId && <button type="button" className="primary-action" onClick={() => transactionDialog.current?.showModal()} aria-haspopup="dialog"><Icon name="Plus" />Add transaction</button>}
            </div>
          </div>
          {loading ? <div className="skeleton-layout" aria-busy="true" aria-label="Loading dashboard"><div /><div /><div /></div> : (
            <>
              {screen === 'Overview' && (account.householdId ? <MonthlyTransactions
                key={period.month}
                revision={transactionRevision}
                householdId={account.householdId}
                ownerId={account.userId}
                month={period.month}
                days={period.days}
              >{(rows) => <OverviewActivity rows={rows} period={period} person={person} householdId={account.householdId!} ownerId={account.userId} revision={transactionRevision} onSeeExpenses={() => navigate('Expenses')} onUncategorized={() => { navigate('Expenses'); setUncategorizedOnly(true); }} />}
              </MonthlyTransactions> : <Panel title="Monthly activity"><Empty title="No household">Your workspace needs to be set up before you can record transactions.</Empty></Panel>)}
              {screen === 'Overview' && account.householdId && <Panel title="Your bank connections">
                <BankConnections key={account.householdId + account.userId} householdId={account.householdId} userId={account.userId}
                  onSynced={() => setTransactionRevision((value) => value + 1)} />
              </Panel>}
              {screen === 'Overview' && account.householdId && <Panel title="Monthly and yearly trends">
                <YearlyTrends key={account.householdId + period.month.slice(0, 4)} revision={transactionRevision}
                  householdId={account.householdId} ownerId={account.userId}
                  initialYear={Number(period.month.slice(0, 4))} />
              </Panel>}
              {screen === 'Overview' && <div className="dashboard-grid equal">
                <Panel title="Savings goals" action={<button type="button" className="text-btn" onClick={() => navigate('Goals')}>View goals →</button>}>
                  {account.householdId ? <SavingsGoals key={account.householdId} householdId={account.householdId} ownerId={account.userId} /> : <p>Your workspace needs to be set up before you can create savings goals.</p>}
                </Panel>
                <Panel title="Payment cards" action={<button type="button" className="text-btn" onClick={() => navigate('Cards')}>View cards →</button>}>{account.householdId ? <PaymentCards householdId={account.householdId} userId={account.userId} revision={transactionRevision} /> : <p>Your workspace needs to be set up before you can view cards.</p>}</Panel>
              </div>}
              {screen === 'Expenses' && <>
                <Panel title="Expense activity" action={account.householdId && <button type="button" className="text-btn" onClick={() => setTransactionKind('expense')}>Add expense</button>}>
                  {account.householdId ? <MonthlyTransactions
                    key={period.month}
                    revision={transactionRevision}
                    householdId={account.householdId}
                    ownerId={account.userId}
                    month={period.month}
                    days={period.days}
                    kind="expense"
                  >{(rows) => <FilteredExpenses rows={rows} short={period.short} uncategorized={uncategorizedOnly} onUncategorizedChange={setUncategorizedOnly} householdId={account.householdId!} userId={account.userId} onSaved={() => { setTransactionRevision((value) => value + 1); setAnnouncement('Category updated.'); }} />}</MonthlyTransactions> : <Empty title="No household">Your workspace needs to be set up before you can record expenses.</Empty>}
                </Panel>
                {localItems.length > 0 && (
                  <Panel title="Expenses saved on this device">
                    <Transactions items={localItems} short={period.short} />
                  </Panel>
                )}
              </>}
              {screen === 'Income' && <Panel title="Income activity" action={account.householdId && <button type="button" className="text-btn" onClick={() => setTransactionKind('income')}>Add income</button>}>
                {account.householdId ? <MonthlyTransactions
                  key={period.month}
                  revision={transactionRevision}
                  householdId={account.householdId}
                  ownerId={account.userId}
                  month={period.month}
                  days={period.days}
                  kind="income"
                >{(rows) => <>
                  <p>Total income <strong className="mono">{money(rows.reduce((total, row) => total + row.amount_cents, 0) / 100)}</strong></p>
                  <DatabaseTransactions rows={rows} short={period.short} />
                </>}</MonthlyTransactions> : <Empty title="No household">Your workspace needs to be set up before you can record income.</Empty>}
              </Panel>}
              {screen === 'Cards' && <Panel title="Payment cards" action={account.householdId &&
                <ManualCardForm householdId={account.householdId} onSaved={() => {
                  setTransactionRevision((value) => value + 1);
                  setAnnouncement('Credit card added.');
                }} />
              }>
                {account.householdId
                  ? <PaymentCards editable householdId={account.householdId} userId={account.userId} revision={transactionRevision} />
                  : <p>Your workspace needs to be set up before you can view cards.</p>}
              </Panel>}
              {(screen === 'Expenses' || screen === 'Cards') && account.householdId && <TransferActivity
                onTransferSaved={() => setTransactionRevision((value) => value + 1)}
                key={account.householdId + period.month}
                householdId={account.householdId}
                userId={account.userId}
                individual
                firstDay={period.month + '-01'}
                lastDay={period.month + '-' + period.days}
                defaultDay={period.month + '-' + String(period.through || 1).padStart(2, '0')}
              />}
              {screen === 'Goals' && <Panel title="Savings goals">
                {account.householdId ? <SavingsGoals key={account.householdId} householdId={account.householdId} ownerId={account.userId} editable /> : <p>Your workspace needs to be set up before you can create savings goals.</p>}
              </Panel>}
              {screen === 'Investments' && <Panel title="Sample holdings"><ul className="investment-list">{investments.filter((item) => item.person === person).map((item) => <li key={item.ticker}><div><strong>{item.ticker}</strong><span>{item.name}</span></div><Avatar person={item.person} label /><strong className="mono">{money(item.value)}</strong></li>)}</ul></Panel>}
            </>
          )}
        </main>
      </div>

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        {mobileTabs.map(([name]) => <button key={name} type="button" aria-current={screen === name ? 'page' : undefined} onClick={() => navigate(name)}><Icon name={name} />{name}</button>)}
        <button type="button" aria-current={screen === 'Income' || screen === 'Investments' ? 'page' : undefined} aria-haspopup="dialog" onClick={() => moreDialog.current?.showModal()}><Icon name="More" />More</button>
      </nav>
      {account.householdId && <button className="expense-fab" type="button" aria-label={screen === 'Income' ? 'Add income' : 'Add expense'} aria-haspopup="dialog" onClick={() => setTransactionKind(screen === 'Income' ? 'income' : 'expense')}>+</button>}
      <span className={announcement || removed ? 'expense-confirmation' : 'sr-status'} role="status">{removed ? 'Authenticator removed.' : announcement}</span>
      <dialog ref={signOutDialog} className="glass mobile-dialog" aria-labelledby="signout-title"
        aria-describedby="signout-description" onClose={() => setSignOutError(null)}
        onCancel={event => { if (signingOut) event.preventDefault(); }}>
        <div className="expense-form">
          <h2 id="signout-title">Sign out from all devices?</h2>
          <p id="signout-description">You’ll sign out here immediately. Other devices may stay signed in until their access tokens expire.</p>
          {signOutError?.scope === 'global' && <p role="alert">{signOutError.message}</p>}
          <button type="button" className="account-signout" disabled={!!signingOut}
            onClick={() => signOutDialog.current?.close()}>Cancel</button>
          <button type="button" className="save-expense" disabled={!!signingOut}
            onClick={() => requestSignOut('global')}>{signingOut === 'global' ? 'Signing out…' : 'Confirm sign out'}</button>
        </div>
      </dialog>
      {enrolling && supabase && <MfaEnrollmentDialog client={supabase} onRemoved={onRemoved} onClose={() => setEnrolling(false)} />}
      {editingProfile && <EditProfileDialog account={account} onClose={() => setEditingProfile(false)} />}
      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
      <dialog ref={transactionDialog} className="glass mobile-dialog more-dialog" aria-labelledby="transaction-choice-title">
        <div className="dialog-heading"><h2 id="transaction-choice-title">Add transaction</h2><button type="button" aria-label="Close transaction choices" onClick={() => transactionDialog.current?.close()}>×</button></div>
        <button type="button" onClick={() => { transactionDialog.current?.close(); setTransactionKind('expense'); }}><Icon name="Expenses" /> Add expense</button>
        <button type="button" onClick={() => { transactionDialog.current?.close(); setTransactionKind('income'); }}><Icon name="Income" /> Add income</button>
      </dialog>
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
          {searchPages.map(([name]) => <button key={name} type="button" onClick={() => navigate(name)}><Icon name={name} />{name}</button>)}
          {searchItems.map((item) => <button key={item.id} type="button" onClick={() => navigate(item.amount > 0 ? 'Income' : 'Expenses')}><Avatar person={item.person} />{item.merchant}<span className="mono search-amount">{money(item.amount)}</span></button>)}
          {!searchPages.length && !searchItems.length && <Empty title="No results">Try a page name, merchant, or category.</Empty>}
        </div>
      </dialog>
    </div>
  );
}
