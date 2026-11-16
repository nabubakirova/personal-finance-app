import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { money } from './finance';
import { colors } from './theme';

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text accessibilityRole="header" style={styles.panelTitle}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

export function Metric({ label, amount, icon, tone = 'accent' }: {
  label: string;
  amount: number;
  icon: string;
  tone?: 'accent' | 'warning';
}) {
  return (
    <View style={styles.metric}>
      <View style={[styles.metricIcon, tone === 'warning' && styles.warningIcon]}>
        <Text accessible={false} style={tone === 'warning' ? styles.warningGlyph : styles.accentGlyph}>{icon}</Text>
      </View>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricAmount}>{money(amount)}</Text>
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <View accessibilityLabel={label} style={styles.segmented}>
      {options.map((option) => (
        <Pressable
          key={option}
          accessibilityRole="button"
          accessibilityState={{ selected: option === value }}
          onPress={() => onChange(option)}
          style={[styles.segment, option === value && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, option === value && styles.segmentTextActive]}>{option}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.link}>
      <Text style={styles.linkText}>{label} →</Text>
    </Pressable>
  );
}

export function DetailRow({ name, detail, amount, secondary, icon, positive }: {
  name: string;
  detail: string;
  amount: string;
  secondary?: string;
  icon: string;
  positive?: boolean;
}) {
  return (
    <View style={styles.row}>
      <View style={[styles.rowIcon, positive && styles.incomeIcon]}>
        <Text accessible={false} style={styles.rowGlyph}>{icon}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{name}</Text>
        <Text style={styles.rowDetail}>{detail}</Text>
      </View>
      <View style={styles.rowValue}>
        <Text style={[styles.rowAmount, positive && styles.positive]}>{amount}</Text>
        {secondary && <Text style={styles.rowDetail}>{secondary}</Text>}
      </View>
    </View>
  );
}

export function Progress({ value, color }: { value: number; color: string }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { backgroundColor: color, width: `${Math.max(0, Math.min(1, value)) * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 21, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  panelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 },
  panelTitle: { color: colors.ink, fontSize: 19, fontWeight: '700', letterSpacing: -0.35 },
  metric: { flex: 1, backgroundColor: colors.surface, padding: 16, borderRadius: 16, borderColor: colors.line, borderWidth: 1, gap: 7, minWidth: 0 },
  metricIcon: { backgroundColor: colors.accentBackground, borderRadius: 10, width: 35, height: 35, justifyContent: 'center', alignItems: 'center' },
  warningIcon: { backgroundColor: colors.warningBackground },
  accentGlyph: { color: colors.accent, fontSize: 19 },
  warningGlyph: { color: colors.warning, fontSize: 19 },
  metricLabel: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  metricAmount: { color: colors.ink, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.6 },
  segmented: { flexDirection: 'row', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, padding: 3, borderRadius: 12, alignSelf: 'flex-start', gap: 2 },
  segment: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 9 },
  segmentActive: { backgroundColor: colors.selected },
  segmentText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  segmentTextActive: { color: colors.accent },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 65, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line },
  rowIcon: { backgroundColor: colors.canvas, borderRadius: 10, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  incomeIcon: { backgroundColor: colors.accentBackground },
  rowGlyph: { fontSize: 17, color: colors.accent },
  rowText: { flex: 1, gap: 3 },
  rowName: { fontSize: 14, fontWeight: '700', color: colors.ink },
  rowDetail: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  rowValue: { alignItems: 'flex-end', gap: 3 },
  rowAmount: { color: colors.ink, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  positive: { color: colors.accent },
  track: { height: 7, borderRadius: 4, backgroundColor: colors.accentBackground, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
});
