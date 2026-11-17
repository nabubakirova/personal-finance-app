export type Person = 'You' | 'Partner';
export type Category = 'Bills' | 'Groceries' | 'Shopping' | 'Dining' | 'Transport' | 'Income';
export type Transaction = {
  id: string; day: number; merchant: string; mark: string; category: Category;
  amount: number; person: Person; status?: 'Pending' | 'Recurring';
};

export const people: Record<Person, { color: string; initials: string }> = {
  You: { color: '#7DD3BC', initials: 'Y' },
  Partner: { color: '#A8B5FF', initials: 'P' },
};
export const budgets: { name: Exclude<Category, 'Income'>; limit: number; mark: string; color: string }[] = [
  { name: 'Bills', limit: 2100, mark: '⌂', color: '#A8B5FF' },
  { name: 'Groceries', limit: 650, mark: '▦', color: '#7DD3BC' },
  { name: 'Shopping', limit: 400, mark: '◇', color: '#e2a9cc' },
  { name: 'Dining', limit: 350, mark: '◉', color: '#ecbc80' },
  { name: 'Transport', limit: 280, mark: '↗', color: '#99a7d3' },
];

const november: Transaction[] = [
  { id: 'n15', day: 15, merchant: 'Blue Bottle Coffee', mark: '◉', category: 'Dining', amount: -18.75, person: 'Partner', status: 'Pending' },
  { id: 'n14', day: 14, merchant: 'Trader Joe’s', mark: 'TJ', category: 'Groceries', amount: -86.42, person: 'You' },
  { id: 'n13', day: 13, merchant: 'Direct deposit', mark: '↓', category: 'Income', amount: 3250, person: 'You', status: 'Recurring' },
  { id: 'n12', day: 12, merchant: 'Costco Wholesale', mark: 'C', category: 'Groceries', amount: -148.26, person: 'Partner' },
  { id: 'n11', day: 11, merchant: 'Amazon', mark: 'a', category: 'Shopping', amount: -124.50, person: 'You' },
  { id: 'n10', day: 10, merchant: 'Pacific Gas & Electric', mark: 'ϟ', category: 'Bills', amount: -112.75, person: 'You', status: 'Recurring' },
  { id: 'n9', day: 9, merchant: 'Shell', mark: 'S', category: 'Transport', amount: -52.60, person: 'Partner' },
  { id: 'n7', day: 7, merchant: 'Direct deposit', mark: '↓', category: 'Income', amount: 2950, person: 'Partner', status: 'Recurring' },
  { id: 'n5', day: 5, merchant: 'Studio North', mark: 'N', category: 'Income', amount: 420, person: 'You' },
  { id: 'n4', day: 4, merchant: 'Sweetgreen', mark: 'sg', category: 'Dining', amount: -43.20, person: 'You' },
  { id: 'n2', day: 2, merchant: 'Apartment rent', mark: '⌂', category: 'Bills', amount: -1560, person: 'Partner', status: 'Recurring' },
];
const october: Transaction[] = [
  { id: 'o30', day: 30, merchant: 'Direct deposit', mark: '↓', category: 'Income', amount: 3250, person: 'You', status: 'Recurring' },
  { id: 'o28', day: 28, merchant: 'Costco Wholesale', mark: 'C', category: 'Groceries', amount: -158.80, person: 'Partner' },
  { id: 'o24', day: 24, merchant: 'Direct deposit', mark: '↓', category: 'Income', amount: 2950, person: 'Partner', status: 'Recurring' },
  { id: 'o16', day: 16, merchant: 'Shell', mark: 'S', category: 'Transport', amount: -48.60, person: 'You' },
  { id: 'o5', day: 5, merchant: 'Trader Joe’s', mark: 'TJ', category: 'Groceries', amount: -95.12, person: 'You' },
  { id: 'o2', day: 2, merchant: 'Apartment rent', mark: '⌂', category: 'Bills', amount: -1560, person: 'Partner', status: 'Recurring' },
];

export const periods = [
  { name: 'October 2026', month: '2026-10', short: 'Oct', days: 31, through: 31, upcoming: 0, transactions: october },
  { name: 'November 2026', month: '2026-11', short: 'Nov', days: 30, through: 15, upcoming: 420, transactions: november },
  { name: 'December 2026', month: '2026-12', short: 'Dec', days: 31, through: 0, upcoming: 0, transactions: [] },
];

export const goals = [
  { name: 'Emergency fund', mark: '◇', saved: 8400, target: 12000, person: 'You' },
  { name: 'Japan trip', mark: '↗', saved: 2650, target: 4500, person: 'Partner' },
] satisfies { name: string; mark: string; saved: number; target: number; person: Person }[];

export const paymentCards = [
  { name: 'Chase Sapphire', last: '4821', spent: 1268.52, limit: 6000, person: 'You' },
  { name: 'Capital One Venture', last: '7306', spent: 814.40, limit: 5000, person: 'Partner' },
] satisfies { name: string; last: string; spent: number; limit: number; person: Person }[];

export const investments = [
  { ticker: 'VTI', name: 'Total Stock Market ETF', value: 4920, person: 'You' },
  { ticker: 'VXUS', name: 'International Stock ETF', value: 1965, person: 'Partner' },
  { ticker: 'BND', name: 'Total Bond Market ETF', value: 1752, person: 'You' },
] satisfies { ticker: string; name: string; value: number; person: Person }[];

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const money = (value: number) => dollars.format(value);
export const roundedMoney = (value: number) => whole.format(value);
export const sum = (items: Pick<Transaction, 'amount'>[]) => items.reduce((total, item) => total + item.amount, 0);
