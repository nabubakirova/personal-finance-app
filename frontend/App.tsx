import { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { BalanceOrbit } from './src/BalanceOrbit';
import { DashboardBackdrop } from './src/DashboardBackdrop';
import { DetailRow, Metric, Panel, Progress, Segmented, TextButton } from './src/components';
import { cards, forScope, holdings, money, period, screens, spendingGrouping, totals, transactions } from './src/finance';
import type { Scope, Screen } from './src/finance';
import { categoryColors, colors } from './src/theme';

const icons: Record<Screen, string> = {
  Overview: '⌂', Expenses: '↗', Cards: '▤', Income: '↙', Investments: '⌁',
};

const subtitles: Record<Screen, string> = {
  Overview: 'Your money in and out this month.',
  Expenses: 'See what you spent and where it went.',
  Cards: 'Track balances, credit limits, and due dates.',
  Income: 'See where your money came from this month.',
  Investments: 'Review holdings, market value, and gains or losses.',
};

export default function App() {
  const [screen, setScreen] = useState<Screen>('Overview');
  const [scope, setScope] = useState<Scope>('Household');
  const { width } = useWindowDimensions();
  const desktop = width >= 980;
  const compact = width < 520;

  const items = forScope(transactions, scope);
  const summary = totals(items);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={[styles.frame, desktop && styles.frameWide]}>
        <View style={desktop ? styles.sidebar : styles.mobileHeader}>
          <View style={styles.brand}>
            <View style={styles.brandMark}><Text style={styles.brandGlyph}>of</Text></View>
            <Text style={styles.brandTitle}>Our Finance</Text>
          </View>
          <View style={desktop ? styles.nav : styles.mobileNav}>
            {screens.map((name) => (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityState={{ selected: screen === name }}
                onPress={() => setScreen(name)}
                style={[styles.navItem, !desktop && styles.mobileNavItem, screen === name && styles.navActive]}
              >
                <Text accessible={false} style={[styles.navIcon, screen === name && styles.navActiveText]}>{icons[name]}</Text>
                <Text style={[styles.navText, !desktop && styles.mobileNavText, screen === name && styles.navActiveText]}>{name}</Text>
              </Pressable>
            ))}
          </View>
          {desktop && <Text style={styles.sidebarNote}>Prototype · Sample data</Text>}
        </View>

        <View style={styles.scroll}>
          <DashboardBackdrop />
          <ScrollView key={screen} style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            <View style={[styles.content, compact && styles.compactContent]}>
              <View style={styles.pageHeader}>
                <View style={styles.pageHeading}>
                  <Text style={styles.period}>{period}{!desktop && ' · Sample data'}</Text>
                  <Text accessibilityRole="header" style={[styles.heading, compact && styles.headingCompact]}>{screen}</Text>
                  <Text style={styles.subtitle}>{subtitles[screen]}</Text>
                </View>
                <Segmented<Scope> options={['Household', 'Individual']} value={scope} onChange={setScope} label="Finance view" />
              </View>

              {screen === 'Overview' && (
                <>
                  <View style={[styles.overviewTop, desktop && styles.overviewTopWide]}>
                    <View style={styles.hero}>
                      <BalanceOrbit compact={width < 1200} />
                      <Text style={styles.heroLabel}>Left over this month</Text>
                      <Text style={[styles.heroAmount, compact && styles.heroAmountCompact]}>{money(summary.remaining)}</Text>
                      <Text style={styles.heroFoot}>{scope === 'Household' ? 'Combined household' : 'Your individual view'}</Text>
                    </View>
                    <View style={styles.metrics}>
                      <Metric label="Income" amount={summary.income} icon="↙" />
                      <Metric label="Expenses" amount={summary.expenses} icon="↗" tone="warning" />
                    </View>
                  </View>
                  <View style={[styles.columns, desktop && styles.columnsWide]}>
                    <View style={styles.chartColumn}><CashFlow items={items} /></View>
                    <View style={styles.listColumn}>
                      <Spending items={items} />
                    </View>
                  </View>
                  <Panel title="Recent transactions" action={<TextButton label="See expenses" onPress={() => setScreen('Expenses')} />}>
                    <TransactionRows items={items.slice(0, 5)} />
                  </Panel>
                </>
              )}

              {screen === 'Expenses' && (
                <View style={[styles.columns, desktop && styles.columnsWide]}>
                  <View style={styles.chartColumn}>
                    <Panel title="Expense activity"><TransactionRows items={items.filter((item) => item.amount < 0)} /></Panel>
                  </View>
                  <View style={styles.listColumn}><Spending items={items} filterable /></View>
                </View>
              )}

              {screen === 'Cards' && <Cards scope={scope} wide={desktop} />}
              {screen === 'Income' && (
                <>
                  <View style={styles.metrics}><Metric label="Total income" amount={summary.income} icon="↙" /></View>
                  <Panel title="Income activity"><TransactionRows items={items.filter((item) => item.amount > 0)} /></Panel>
                </>
              )}
              {screen === 'Investments' && <Investments scope={scope} compact={compact} />}
            </View>
          </ScrollView>
        </View>
      </View>
    </SafeAreaView>
  );
}

function TransactionRows({ items }: { items: typeof transactions }) {
  return items.map((item) => (
    <DetailRow
      key={item.id}
      name={item.name}
      detail={`${item.category} · ${item.owner}`}
      amount={item.amount > 0 ? `+${money(item.amount)}` : money(item.amount)}
      secondary={item.date}
      icon={item.amount > 0 ? '↙' : '↗'}
      positive={item.amount > 0}
    />
  ));
}

function CashFlow({ items }: { items: typeof transactions }) {
  // Both bars use the same scale, so their heights can be compared directly.
  const groups = [[1, 4], [5, 8], [9, 12], [13, 15]].map(([start, end]) => ({
    label: `${start}–${end}`,
    ...totals(items.filter((item) => item.day >= start && item.day <= end)),
  }));
  const peak = Math.max(1, ...groups.flatMap(({ income, expenses }) => [income, expenses]));
  const tickSize = Math.ceil(peak / 1000) * 250;
  const max = tickSize * 4;
  const plotHeight = 120;

  return (
    <Panel title="Cash flow">
      <View style={styles.chartLegend}>
        <View style={styles.legendItem}><View style={[styles.dot, styles.incomeBar]} /><Text style={styles.small}>Income</Text></View>
        <View style={styles.legendItem}><View style={[styles.dot, styles.expenseBar]} /><Text style={styles.small}>Expenses</Text></View>
      </View>
      <View style={styles.chart}>
        <View style={styles.chartGrid} pointerEvents="none" aria-hidden>
          {[4, 3, 2, 1, 0].map((step) => (
            <View key={step} style={[styles.chartTick, { top: (4 - step) * plotHeight / 4 }]}>
              <Text style={styles.tickLabel}>{money(step * tickSize).replace(/\.00$/, '')}</Text>
              <View style={styles.tickLine} />
            </View>
          ))}
        </View>
        {groups.map(({ label, income, expenses }) => (
          <View key={label} style={styles.chartGroup} accessible accessibilityLabel={`November ${label}. Income ${money(income)}. Expenses ${money(expenses)}.`}>
            <View style={[styles.barPair, { height: plotHeight }]}>
              <View style={[styles.bar, styles.incomeBar, { height: income / max * plotHeight }]} />
              <View style={[styles.bar, styles.expenseBar, { height: expenses / max * plotHeight }]} />
            </View>
            <Text style={styles.chartLabel}>Nov {label}</Text>
          </View>
        ))}
      </View>
    </Panel>
  );
}

function Spending({ items, filterable }: { items: typeof transactions; filterable?: boolean }) {
  const [group, setGroup] = useState<'Category' | 'Merchant'>('Category');
  const { expenses } = totals(items);
  const amounts = spendingGrouping(items, group === 'Category' ? 'category' : 'name');
  return (
    <Panel title={group === 'Category' ? 'Spending by category' : 'Spending by merchant'}>
      {filterable && (
        <View style={styles.groupControl}>
          <Segmented options={['Category', 'Merchant']} value={group} onChange={setGroup} label="Group spending" />
        </View>
      )}
      {amounts.map(([label, amount]) => (
        <View key={label} style={styles.spendingRow}>
          <View style={styles.spendingLabels}>
            <Text style={styles.spendingLabel}>{label}</Text>
            <Text style={styles.spendingAmount}>{money(amount)}</Text>
          </View>
          <Progress value={amount / expenses} color={categoryColors[label] ?? colors.accent} />
        </View>
      ))}
    </Panel>
  );
}

function Cards({ scope, wide }: { scope: Scope; wide: boolean }) {
  const visible = forScope(cards, scope);
  return (
    <View style={[styles.cardGrid, wide && styles.cardGridWide]}>
      {visible.map((card) => (
        <View key={card.lastFour} style={[styles.creditCard, wide && styles.creditCardWide]}>
          <Text style={styles.creditOwner}>{card.owner} · •••• {card.lastFour}</Text>
          <Text accessibilityRole="header" style={styles.creditTitle}>{card.name}</Text>
          <Text style={styles.creditBalance}>{money(card.balance)}</Text>
          <Progress value={card.balance / card.limit} color={colors.accent} />
          <Text style={styles.small}>of {money(card.limit)} limit · Due {card.due}</Text>
        </View>
      ))}
    </View>
  );
}

function Investments({ scope, compact }: { scope: Scope; compact: boolean }) {
  const visible = forScope(holdings, scope);
  const value = visible.reduce((sum, item) => sum + item.value, 0);
  const gain = value - visible.reduce((sum, item) => sum + item.cost, 0);
  return (
    <>
      <View style={[styles.metrics, compact && styles.metricsStack]}>
        <Metric label="Portfolio value" amount={value} icon="⌁" />
        <Metric label="Unrealized gain / loss" amount={gain} icon={gain >= 0 ? '↗' : '↘'} tone={gain >= 0 ? 'accent' : 'warning'} />
      </View>
      <Panel title="Holdings">
        {visible.map((item) => (
          <DetailRow key={item.ticker} name={item.ticker} detail={`${item.name} · ${item.owner}`} amount={money(item.value)} secondary={`${item.shares} shares`} icon="⌁" />
        ))}
      </Panel>
    </>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas, paddingTop: Platform.OS === 'android' ? 30 : 0 },
  frame: { flex: 1 },
  frameWide: { flexDirection: 'row' },
  sidebar: { width: 218, backgroundColor: colors.navigation, padding: 21, gap: 34, borderRightWidth: 1, borderColor: colors.line },
  mobileHeader: { backgroundColor: colors.navigation, paddingHorizontal: 10, paddingTop: 12, paddingBottom: 7, gap: 10, borderBottomWidth: 1, borderColor: colors.line },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 35, height: 35, borderRadius: 10, backgroundColor: colors.accent, justifyContent: 'center', alignItems: 'center' },
  brandGlyph: { color: colors.navigation, fontSize: 17, fontWeight: '800', letterSpacing: -0.8 },
  brandTitle: { color: colors.ink, fontSize: 19, fontWeight: '700', letterSpacing: -0.45 },
  nav: { gap: 5 },
  mobileNav: { flexDirection: 'row', justifyContent: 'space-between', gap: 2 },
  navItem: { flexDirection: 'row', gap: 11, alignItems: 'center', minHeight: 44, paddingHorizontal: 12, borderRadius: 9 },
  mobileNavItem: { flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 2, paddingHorizontal: 1 },
  navActive: { backgroundColor: colors.selected },
  navIcon: { color: colors.muted, fontSize: 18, width: 21, textAlign: 'center' },
  navText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  mobileNavText: { fontSize: 10, textAlign: 'center' },
  navActiveText: { color: colors.accent },
  sidebarNote: { color: colors.muted, fontSize: 12, marginTop: 'auto' },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  content: { width: '100%', maxWidth: 1360, alignSelf: 'center', paddingHorizontal: 32, paddingTop: 32, paddingBottom: 32, gap: 16 },
  compactContent: { paddingHorizontal: 14, paddingTop: 20, paddingBottom: 24, gap: 12 },
  pageHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 3 },
  pageHeading: { gap: 4 },
  period: { color: colors.accent, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  heading: { fontSize: 49, lineHeight: 54, color: colors.ink, letterSpacing: -1.8, fontWeight: '800' },
  headingCompact: { fontSize: 37, lineHeight: 44, letterSpacing: -1.1 },
  subtitle: { color: colors.muted, lineHeight: 20, fontSize: 14 },
  overviewTop: { gap: 12 },
  overviewTopWide: { flexDirection: 'row', gap: 16 },
  hero: { flex: 1.18, backgroundColor: colors.hero, borderRadius: 18, padding: 23, gap: 7, overflow: 'hidden', borderWidth: 1, borderColor: colors.orbit },
  heroLabel: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  heroAmount: { color: colors.ink, fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -2, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  heroAmountCompact: { fontSize: 34, lineHeight: 42 },
  heroFoot: { color: colors.accent, fontSize: 13, fontWeight: '600', marginTop: 2 },
  metrics: { flex: 1, flexDirection: 'row', gap: 12 },
  metricsStack: { flexDirection: 'column' },
  columns: { gap: 16 },
  columnsWide: { flexDirection: 'row' },
  chartColumn: { flex: 1.38, minWidth: 0 },
  listColumn: { flex: 1, minWidth: 0 },
  chartLegend: { flexDirection: 'row', gap: 15, marginBottom: 13 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  small: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  chart: { flexDirection: 'row', gap: 6, paddingLeft: 47, marginTop: 8 },
  chartGrid: { position: 'absolute', top: 0, left: 0, right: 0 },
  chartTick: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 7, height: 14, marginTop: -7 },
  tickLabel: { width: 40, textAlign: 'right', color: colors.muted, fontSize: 10, fontVariant: ['tabular-nums'] },
  tickLine: { flex: 1, height: 1, backgroundColor: colors.line },
  chartGroup: { flex: 1, minWidth: 0, alignItems: 'center', gap: 10 },
  barPair: { width: '100%', flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: 5 },
  bar: { width: '28%', maxWidth: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  incomeBar: { backgroundColor: colors.accent },
  expenseBar: { backgroundColor: colors.blue },
  chartLabel: { color: colors.muted, fontSize: 11, textAlign: 'center' },
  groupControl: { marginBottom: 10 },
  spendingRow: { marginBottom: 10, gap: 6 },
  spendingLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 7 },
  spendingLabel: { flex: 1, color: colors.ink, fontSize: 13, fontWeight: '600' },
  spendingAmount: { color: colors.ink, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cardGrid: { gap: 13 },
  cardGridWide: { flexDirection: 'row' },
  creditCard: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 20, gap: 9 },
  creditCardWide: { flex: 1 },
  creditOwner: { color: colors.muted, fontSize: 13 },
  creditTitle: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  creditBalance: { color: colors.accent, fontSize: 25, fontWeight: '700' },
});
