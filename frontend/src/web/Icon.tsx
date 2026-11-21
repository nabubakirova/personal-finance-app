const paths = {
  Overview: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  Expenses: 'M6 18 18 6M6 6h12v12',
  Cards: 'M3 5h18v14H3ZM3 9h18M7 15h3',
  Income: 'M18 6 6 18M6 6v12h12',
  Investments: 'M3 18 9 12l4 3 8-10M15 5h6v6',
  Goals: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  More: 'M5 11v2M12 11v2M19 11v2',
  Search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 6 6',
  Plus: 'M12 5v14M5 12h14',
  Appearance: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18M12 6a6 6 0 0 1 0 12',
  Bank: 'M3 9 12 3l9 6ZM5 10v8M10 10v8M14 10v8M19 10v8M3 21h18M3 18h18',
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg className="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
