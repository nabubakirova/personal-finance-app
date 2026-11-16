import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { colors } from './theme';

export function BalanceOrbit({ compact }: { compact: boolean }) {
  const [reduceMotion, setReduceMotion] = useState(true);
  const rotation = useRef(new Animated.Value(0)).current;

  // Wait for the device preference before starting the decorative animation.
  useEffect(() => {
    let active = true;
    let preferenceChanged = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      preferenceChanged = true;
      setReduceMotion(enabled);
    });
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active && !preferenceChanged) setReduceMotion(enabled);
    }).catch(() => {
      // Keep the orbit still if the preference is unavailable.
    });
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  // The same animation value drives both symbols, in opposite directions.
  useEffect(() => {
    rotation.setValue(0);
    if (reduceMotion) return;
    const animation = Animated.loop(Animated.timing(rotation, {
      toValue: 1,
      duration: 14000,
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    }));
    animation.start();
    return () => animation.stop();
  }, [reduceMotion, rotation]);

  const outerAngle = rotation.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '330deg'] });
  const innerAngle = rotation.interpolate({ inputRange: [0, 1], outputRange: ['140deg', '-220deg'] });

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      pointerEvents="none"
      style={[styles.art, compact && styles.artCompact]}
    >
      <View style={styles.halo} />
      <View style={styles.outerRing} />
      <View style={styles.innerRing} />
      <Animated.View style={[styles.outerRing, styles.movingRing, { transform: [{ rotate: outerAngle }] }]}>
        <View style={[styles.satellite, styles.outerSatellite]} />
      </Animated.View>
      <Animated.View style={[styles.innerRing, styles.movingRing, { transform: [{ rotate: innerAngle }] }]}>
        <View style={[styles.satellite, styles.innerSatellite]} />
      </Animated.View>
      <View style={styles.core}><Text style={styles.coreSymbol}>◇</Text></View>
    </View>
  );
}

const styles = StyleSheet.create({
  art: { position: 'absolute', right: 21, top: '50%', marginTop: -70, width: 140, height: 140, alignItems: 'center', justifyContent: 'center' },
  artCompact: { right: -13, transform: [{ scale: 0.62 }], opacity: 0.74 },
  halo: { position: 'absolute', width: 136, height: 136, borderRadius: 68, backgroundColor: 'rgba(90, 131, 255, 0.13)' },
  outerRing: { position: 'absolute', width: 113, height: 113, borderRadius: 57, borderWidth: 1, borderColor: colors.orbit },
  innerRing: { position: 'absolute', width: 77, height: 77, borderRadius: 39, borderWidth: 1, borderColor: colors.orbit },
  movingRing: { borderColor: 'transparent' },
  satellite: { position: 'absolute', left: '50%', borderWidth: 1, borderRadius: 2, transform: [{ rotate: '45deg' }] },
  outerSatellite: { width: 10, height: 10, marginLeft: -5, top: -6, backgroundColor: colors.accent, borderColor: colors.ink },
  innerSatellite: { width: 8, height: 8, marginLeft: -4, top: -5, backgroundColor: colors.blue, borderColor: colors.ink },
  core: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  coreSymbol: { color: colors.accent, fontSize: 25, lineHeight: 29 },
});
