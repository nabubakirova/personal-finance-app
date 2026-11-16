import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { DimensionValue } from 'react-native';

const gridSize = 52;
const stars = [
  [4, 11], [9, 73], [13, 40], [19, 4], [24, 86], [31, 16], [34, 68],
  [43, 34], [47, 81], [55, 9], [61, 51], [67, 95], [73, 22], [79, 59],
  [84, 7], [89, 36], [94, 77], [98, 16],
];

export function DashboardBackdrop() {
  const { width, height } = useWindowDimensions();
  const columns = Math.ceil(width / gridSize);
  const rows = Math.ceil(height / gridSize);

  return (
    <View style={styles.backdrop} pointerEvents="none" aria-hidden>
      {Array.from({ length: columns }, (_, index) => (
        <View key={index} style={[styles.vertical, { left: index * gridSize }]} />
      ))}
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={[styles.horizontal, { top: index * gridSize }]} />
      ))}
      <View style={styles.outerOrbit} />
      <View style={styles.innerOrbit} />
      {stars.map(([x, y], index) => (
        <View
          key={x}
          style={[
            styles.star,
            { left: `${x}%` as DimensionValue, top: `${y}%` as DimensionValue },
            index % 4 === 0 && styles.brightStar,
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  vertical: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(96, 134, 221, 0.075)' },
  horizontal: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(96, 134, 221, 0.075)' },
  outerOrbit: { position: 'absolute', top: -230, right: -170, width: 620, height: 620, borderRadius: 310, borderWidth: 1, borderColor: 'rgba(126, 157, 255, 0.23)' },
  innerOrbit: { position: 'absolute', top: -175, right: -115, width: 510, height: 510, borderRadius: 255, borderWidth: 1, borderColor: 'rgba(126, 157, 255, 0.16)', backgroundColor: 'rgba(46, 74, 145, 0.055)' },
  star: { position: 'absolute', width: 2, height: 2, borderRadius: 2, backgroundColor: 'rgba(158, 201, 255, 0.39)' },
  brightStar: { width: 3, height: 3, backgroundColor: 'rgba(151, 224, 255, 0.62)' },
});
