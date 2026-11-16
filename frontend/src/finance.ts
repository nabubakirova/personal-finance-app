export type Owner = 'You' | 'Partner';
export type Scope = 'Household' | 'Individual';
export type Screen = 'Overview' | 'Expenses' | 'Cards' | 'Income' | 'Investments';

export const screens: Screen[] = ['Overview', 'Expenses', 'Cards', 'Income', 'Investments'];
export const period = 'November 2026';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (amount: number) => currency.format(amount);

type Transaction = {
  id: number;
  name: string;
  category: string;
  date: string;
  day: number;
  amount: number;
  owner: Owner;
};

// Positive amounts are income and negative amounts are expenses in this sample.
export const transactions: Transaction[] = [
  { id: 1, name: "Trader Joe’s", category: 'Groceries', date: 'Nov 14', day: 14, amount: -86.42, owner: 'You' },
  { id: 2, name: 'Payroll', category: 'Salary', date: 'Nov 13', day: 13, amount: 3250, owner: 'You' },
  { id: 3, name: 'Neighborhood Bistro', category: 'Dining', date: 'Nov 12', day: 12, amount: -62.80, owner: 'Partner' },
  { id: 4, name: 'Costco', category: 'Groceries', date: 'Nov 11', day: 11, amount: -148.26, owner: 'Partner' },
  { id: 5, name: 'Electric bill', category: 'Bills', date: 'Nov 10', day: 10, amount: -112.75, owner: 'You' },
  { id: 6, name: 'Payroll', category: 'Salary', date: 'Nov 7', day: 7, amount: 2950, owner: 'Partner' },
  { id: 7, name: 'Amazon', category: 'Shopping', date: 'Nov 6', day: 6, amount: -124.50, owner: 'You' },
  { id: 8, name: 'Freelance project', category: 'Freelance', date: 'Nov 5', day: 5, amount: 420, owner: 'You' },
  { id: 9, name: 'City Market', category: 'Groceries', date: 'Nov 4', day: 4, amount: -172.43, owner: 'You' },
  { id: 10, name: 'Coffee & Co.', category: 'Dining', date: 'Nov 3', day: 3, amount: -43.20, owner: 'You' },
  { id: 11, name: 'Rent', category: 'Bills', date: 'Nov 1', day: 1, amount: -1560, owner: 'Partner' },
];

type Card = { name: string; lastFour: string; owner: Owner; balance: number; limit: number; due: string };
export const cards: Card[] = [
  { name: 'Everyday Rewards', lastFour: '2841', owner: 'You', balance: 486.72, limit: 4500, due: 'Nov 22' },
  { name: 'Household Cash Back', lastFour: '7093', owner: 'Partner', balance: 742.18, limit: 6000, due: 'Nov 26' },
  { name: 'Travel Rewards', lastFour: '5130', owner: 'You', balance: 230.40, limit: 3500, due: 'Dec 2' },
];

type Holding = { ticker: string; name: string; owner: Owner; shares: number; value: number; cost: number };
export const holdings: Holding[] = [
  { ticker: 'VTI', name: 'Total Stock Market ETF', owner: 'You', shares: 18, value: 4920, cost: 4200 },
  { ticker: 'VXUS', name: 'International Stock ETF', owner: 'Partner', shares: 30, value: 1965, cost: 1860 },
  { ticker: 'BND', name: 'Total Bond Market ETF', owner: 'You', shares: 24, value: 1752, cost: 1790 },
];

export function forScope<T extends { owner: Owner }>(items: T[], scope: Scope) {
  return scope === 'Household' ? items : items.filter((item) => item.owner === 'You');
}

export function totals(items: Transaction[]) {
  const income = items.reduce((sum, item) => sum + Math.max(item.amount, 0), 0);
  const expenses = items.reduce((sum, item) => sum + Math.max(-item.amount, 0), 0);
  return { income, expenses, remaining: income - expenses };
}

export function spendingGrouping(items: Transaction[], field: 'category' | 'name') {
  const amounts = new Map<string, number>();
  items.filter((item) => item.amount < 0).forEach((item) => {
    const label = item[field];
    amounts.set(label, (amounts.get(label) ?? 0) - item.amount);
  });
  return [...amounts].sort(([, a], [, b]) => b - a);
}
