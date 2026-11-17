import { useState } from 'react';
import { Icon } from './Icon';

// Website icons downloaded through Google's favicon service and bundled locally.
// Aliases match the merchant names already stored in the household database.
const logos: Record<string, string> = {
  target: 'target.png',
  traderjoes: 'trader-joes.png',
  amazon: 'amazon.png',
  costco: 'costco.png',
  costcowholesale: 'costco.png',
  safeway: 'safeway.png',
  wholefoods: 'whole-foods.png',
  wholefoodsmarket: 'whole-foods.png',
  groceryoutlet: 'grocery-outlet.jpg',
  birite: 'bi-rite.png',
  biritemarket: 'bi-rite.png',
  rainbowgrocery: 'rainbow-grocery.png',
  andronicos: 'andronicos.png',
  andronicoscommunitymarkets: 'andronicos.png',
  zara: 'zara.png',
  macys: 'macys.png',
  patagonia: 'patagonia.png',
  uniqlo: 'uniqlo.png',
  nordstromrack: 'nordstrom-rack.png',
  gap: 'gap.png',
  hm: 'hm.png',
  rei: 'rei.png',
  bluebottlecoffee: 'blue-bottle.png',
  shell: 'shell.png',
  pacificgaselectric: 'pge.png',
  sweetgreen: 'sweetgreen.png',
};

export function MerchantMark({ name, kind = 'expense' }: { name: string | null; kind?: 'income' | 'expense' }) {
  const [failedSource, setFailedSource] = useState<string>();
  const key = name?.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]/g, '');
  const filename = key ? logos[key] : undefined;
  const source = filename ? `./icons/merchants/${filename}` : undefined;
  const hasLogo = source && failedSource !== source;
  const initials = name?.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();

  return <span className={`merchant-mark${hasLogo ? ' store-logo' : ''}`} aria-hidden="true">
    {hasLogo ? <img src={source} alt="" width={24} height={24} loading="lazy" onError={() => setFailedSource(source)} />
      : initials || <Icon name={kind === 'income' ? 'Income' : 'Expenses'} />}
  </span>;
}
