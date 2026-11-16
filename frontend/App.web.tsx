import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { BalanceChart } from './src/web/BalanceChart';
import { QuickExpense } from './src/web/QuickExpense';
import { budgets, goals, investments, money, paymentCards, people, periods, roundedMoney, sum } from './src/web/sample';
import type { Person, Transaction } from './src/web/sample';
import './src/web/dashboard.css';

const navigation = [
  ['Overview', '⌂'], ['Expenses', '↗'], ['Cards', '▤'], ['Income', '↙'], ['Investments', '⌁'], ['Goals', '◎'],
] as const;
type Screen = typeof navigation[number][0];
type Scope = 'Household' | 'Individual';
type SavedExpense = Transaction & { month: string };
const expenseKey = 'our-finance-expenses-v1';
const mobileTabs = navigation.filter(([name]) => name !== 'Income' && name !== 'Investments');

function loadExpenses(): SavedExpense[] {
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
type Spending = { name: string; mark: string; color: string; limit: number; amount: number };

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

function Sparkline({ items, through }: { items: Transaction[]; through: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const values = Array.from({ length: 8 }, (_, index) => sum(items.filter((item) => item.day <= through - 7 + index)));
    const low = Math.min(...values);
    const range = Math.max(1, Math.max(...values) - low);
    context.clearRect(0, 0, 240, 96);
    context.beginPath();
    values.forEach((value, index) => context.lineTo(5 + index * 230 / 7, 82 - (value - low) / range * 68));
    context.strokeStyle = '#a7baff';
    context.lineWidth = 3;
    context.lineJoin = 'round';
    context.stroke();
    context.lineTo(235, 95);
    context.lineTo(5, 95);
    context.closePath();
    const fill = context.createLinearGradient(0, 0, 0, 96);
    fill.addColorStop(0, '#819aff55');
    fill.addColorStop(1, '#819aff00');
    context.fillStyle = fill;
    context.fill();
  }, [items, through]);
  return <div className="hero-sparkline"><canvas ref={canvas} width={240} height={96} role="img" aria-label="Running balance trend over the last seven days" /><span>Last 7 days</span></div>;
}

function Hero({ income, expenses, spending, items, through }: { income: number; expenses: number; spending: Spending[]; items: Transaction[]; through: number }) {
  const [highlight, setHighlight] = useState<string>();
  return (
    <section className="glass hero-web">
      <div className="hero-copy">
        <h2>Left over this month</h2>
        <div className="hero-number"><CountUp value={income - expenses} /></div>
        <dl className="hero-metrics">
          <div><dt><span aria-hidden>↙</span> Income</dt><dd>{money(income)}</dd></div>
          <div><dt><span aria-hidden>↗</span> Expenses</dt><dd>{money(expenses)}</dd></div>
        </dl>
      </div>
      <div className="orbit-web">
        <div className="orbit-gauges" key={spending.map(({ amount }) => amount).join('-')} role="group" aria-label="Budget orbit">
          {spending.map((item, index) => <div className="orbit-layer" data-dimmed={highlight != null && highlight !== item.name} key={item.name} style={{ inset: `${index * 7}%` }} onPointerEnter={() => setHighlight(item.name)} onPointerLeave={() => setHighlight(undefined)} title={`${item.name}: ${Math.round(item.amount / item.limit * 100)}% of budget used`}><Gauge value={item.amount / item.limit * 100} color={item.color} label={`${item.name}: ${Math.round(item.amount / item.limit * 100)}% of budget used`} /></div>)}
          <span className="orbit-center" aria-hidden>◇</span>
        </div>
        <div className="orbit-legend" aria-label="Budget orbit categories">
          {spending.map((item) => <span key={item.name} tabIndex={0} className="orbit-key" style={visualVars(item.color)} onFocus={() => setHighlight(item.name)} onBlur={() => setHighlight(undefined)} onPointerEnter={() => setHighlight(item.name)} onPointerLeave={() => setHighlight(undefined)}><i aria-hidden />{item.name}<span className="hover-label">{Math.round(item.amount / item.limit * 100)}% of budget used</span></span>)}
        </div>
      </div>
      <Sparkline items={items} through={through} />
    </section>
  );
}

function SpendingPanel({ spending, expenses, overview = false }: { spending: Spending[]; expenses: number; overview?: boolean }) {
  return <Panel title="Spending by category"><div className="spending-web">
    {spending.map((item) => {
      const percent = expenses > 0 ? Math.round(item.amount / expenses * 100) : 0;
      return <div key={item.name} className="spend-item" tabIndex={overview ? 0 : undefined} aria-label={overview ? `${item.name}, ${Math.round(item.amount / item.limit * 100)}% of budget used, ${percent}% of spending` : undefined}>
        <span className="spend-icon" style={visualVars(item.color)} aria-hidden>{item.mark}</span>
        <div className="spend-detail">
          <div className="spend-top"><strong>{item.name}</strong><span className="spend-percent">{overview ? `${Math.round(item.amount / item.limit * 100)}% used` : `${percent}%`}</span></div>
          <Progress value={item.amount / item.limit * 100} color={item.color} />
        </div>
        <div className="spend-value"><strong>{money(item.amount)}</strong><span>of {roundedMoney(item.limit)}</span></div>
        {overview && <span className="hover-label" aria-hidden>{percent}% of spending</span>}
      </div>;
    })}
  </div></Panel>;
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

function Savings({ scope }: { scope: Scope }) {
  return <div className="savings-list">{goals.filter((goal) => scope === 'Household' || goal.person === 'You').map((goal) => {
    const color = people[goal.person].color;
    const percent = Math.round(goal.saved / goal.target * 100);
    return <div className="saving" key={goal.name}><div className="saving-ring"><Gauge value={percent} color={color} label={`${percent}% saved`} /><span>{percent}%</span></div><div><strong>{goal.name}</strong><p>{money(goal.saved)} <span>of {roundedMoney(goal.target)}</span></p></div><Avatar person={goal.person} /></div>;
  })}</div>;
}

function Cards({ scope }: { scope: Scope }) {
  const visible = paymentCards.filter((card) => scope === 'Household' || card.person === 'You');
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

export default function WebDashboard() {
  const [screen, setScreen] = useState<Screen>('Overview');
  const [scope, setScope] = useState<Scope>('Household');
  const [month, setMonth] = useState(1);
  const [collapsed, setCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [popover, setPopover] = useState<'notifications' | 'profile'>();
  const [unread, setUnread] = useState(true);
  const [savedExpenses, setSavedExpenses] = useState(loadExpenses);
  const [announcement, setAnnouncement] = useState('');
  const expenseDialog = useRef<HTMLDialogElement>(null);
  const moreDialog = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const period = periods[month];
  const localItems = savedExpenses.filter((item) => item.month === period.name);
  const items = [...localItems, ...period.transactions].filter((item) => scope === 'Household' || item.person === 'You').sort((a, b) => b.day - a.day);
  const through = Math.max(period.through, ...localItems.map((item) => item.day));
  const income = sum(items.filter((item) => item.amount > 0));
  const expenses = -sum(items.filter((item) => item.amount < 0));
  const spending = budgets.map((budget) => ({
    ...budget,
    limit: scope === 'Household' ? budget.limit : budget.limit * .65,
    amount: -sum(items.filter((item) => item.category === budget.name)),
  })).sort((a, b) => b.amount - a.amount);
  const orbitSpending = budgets.map((budget) => spending.find((item) => item.name === budget.name)!);
  const upcoming = period.upcoming * (scope === 'Household' ? 1 : .65);
  const lead = spending[0];
  const projectedSavings = income - expenses - upcoming;
  const search = query.trim().toLowerCase();
  const searchPages = navigation.filter(([name]) => name.toLowerCase().includes(search));
  const searchItems = search ? items.filter((item) => `${item.merchant} ${item.category} ${item.person}`.toLowerCase().includes(search)).slice(0, 5) : [];

  useEffect(() => {
    if (!__DEV__ && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Offline setup failed', error));
    }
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
      if (event.key === expenseKey || event.key === null) setSavedExpenses(loadExpenses());
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  function navigate(next: Screen) {
    setScreen(next);
    setPopover(undefined);
    dialog.current?.close();
    moreDialog.current?.close();
    main.current?.scrollIntoView({ block: 'start' });
  }

  function saveExpense(expense: Pick<Transaction, 'merchant' | 'category' | 'amount' | 'person'>) {
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), (number) => number.toString(16)).join('-');
    const entry: SavedExpense = {
      ...expense, id, mark: expense.merchant[0].toUpperCase(),
      day: through || 1, month: period.name,
    };
    const updated = [entry, ...loadExpenses()];
    try {
      window.localStorage.setItem(expenseKey, JSON.stringify(updated));
    } catch {
      return false;
    }
    setSavedExpenses(updated);
    setAnnouncement(`${expense.merchant} expense saved.`);
    return true;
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
            <button className="profile-button" type="button" aria-label="Profile" aria-expanded={popover === 'profile'} onClick={() => setPopover(popover === 'profile' ? undefined : 'profile')}><Avatar person="You" /></button>
          </div>
          {popover && <section className="top-popover glass" aria-label={popover === 'profile' ? 'Profile' : 'Notifications'}>
            {popover === 'profile' ? <><h2>Household members</h2><Avatar person="You" label /><Avatar person="Partner" label /></> : <><h2>Notifications</h2><p><strong>Chase Sapphire payment</strong><br />Your sample payment is due Nov 22.</p></>}
          </section>}
        </header>

        <main ref={main} className={`dashboard-main ${screen === 'Overview' ? 'overview-view' : ''}`}>
          <div className="page-head"><div><p className="eyebrow">{screen === 'Overview' ? `${scope === 'Household' ? 'The Smith household' : 'Your view'} · Updated 2 min ago` : 'Sample workspace'}</p><h1>{screen}</h1>
            {screen === 'Overview' && items.length > 0 && through < period.days && <p className="overview-subtitle">You're {through} days in and on track to save {roundedMoney(projectedSavings)}.</p>}</div>
            <div className="scope" aria-label="Finance view">{(['Household', 'Individual'] as const).map((name) => <button type="button" key={name} aria-pressed={scope === name} onClick={() => setScope(name)}>{name}</button>)}</div>
          </div>
          {loading ? <div className="skeleton-layout" aria-busy="true" aria-label="Loading dashboard"><div /><div /><div /></div> : (
            <>
              {screen === 'Overview' && (items.length ? <>
                <Hero income={income} expenses={expenses} spending={orbitSpending} items={items} through={through} />
                <div className="dashboard-grid">
                  <Panel title="Running balance"><BalanceChart key={month} items={items} short={period.short} days={period.days} through={through} upcoming={upcoming} scope={scope} /></Panel>
                  <SpendingPanel spending={spending} expenses={expenses} overview />
                </div>
                <div className="insight glass"><span className="insight-mark" aria-hidden>✦</span><div><h2>Insight</h2><p>{lead.name} are <strong>{Math.round(lead.amount / expenses * 100)}%</strong> of your spending. {through < period.days ? <>You’re on track to save <strong>{roundedMoney(projectedSavings)}</strong> after upcoming bills.</> : <>You finished the month with <strong>{roundedMoney(income - expenses)}</strong> left over.</>}</p></div></div>
                <Panel title="Recent transactions" className="overview-transactions" action={<button type="button" className="text-btn" onClick={() => navigate('Expenses')}>See expenses →</button>}><Transactions items={items.slice(0, 5)} short={period.short} overview /></Panel>
              </> : <Panel title="Monthly activity"><Empty title="No activity for this month">Try switching to an earlier month.</Empty></Panel>)}
              {screen === 'Overview' && <div className="dashboard-grid equal">
                <Panel title="Savings goals" action={<button type="button" className="text-btn" onClick={() => navigate('Goals')}>View goals →</button>}><Savings scope={scope} /></Panel>
                <Panel title="Payment cards" action={<button type="button" className="text-btn" onClick={() => navigate('Cards')}>View cards →</button>}><Cards scope={scope} /></Panel>
              </div>}
              {screen === 'Expenses' && <div className="dashboard-grid"><Panel title="Expense activity"><Transactions items={items.filter((item) => item.amount < 0)} short={period.short} /></Panel>{expenses > 0 && <SpendingPanel spending={spending} expenses={expenses} />}</div>}
              {screen === 'Income' && <Panel title="Income activity" action={<strong className="mono">{money(income)}</strong>}><Transactions items={items.filter((item) => item.amount > 0)} short={period.short} /></Panel>}
              {screen === 'Cards' && <Panel title="Payment cards"><Cards scope={scope} /></Panel>}
              {screen === 'Goals' && <Panel title="Savings goals"><Savings scope={scope} /></Panel>}
              {screen === 'Investments' && <Panel title="Holdings"><ul className="investment-list">{investments.filter((item) => scope === 'Household' || item.person === 'You').map((item) => <li key={item.ticker}><div><strong>{item.ticker}</strong><span>{item.name}</span></div><Avatar person={item.person} label /><strong className="mono">{money(item.value)}</strong></li>)}</ul></Panel>}
            </>
          )}
        </main>
      </div>

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        {mobileTabs.map(([name, icon]) => <button key={name} type="button" aria-current={screen === name ? 'page' : undefined} onClick={() => navigate(name)}><span aria-hidden>{icon}</span>{name}</button>)}
        <button type="button" aria-current={screen === 'Income' || screen === 'Investments' ? 'page' : undefined} aria-haspopup="dialog" onClick={() => moreDialog.current?.showModal()}><span aria-hidden>···</span>More</button>
      </nav>
      <button className="expense-fab" type="button" aria-label="Add expense" aria-haspopup="dialog" onClick={() => { setAnnouncement(''); expenseDialog.current?.showModal(); }}>+</button>
      <span className={announcement ? 'expense-confirmation' : 'sr-status'} role="status">{announcement}</span>
      <QuickExpense dialog={expenseDialog} date={`${period.short} ${through || 1}, 2026`} individual={scope === 'Individual'} onSave={saveExpense} />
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
