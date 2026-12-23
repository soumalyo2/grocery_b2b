import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';

interface AppPreloaderProps {
  ready: boolean;
}

export function AppPreloader({ ready }: AppPreloaderProps) {
  const [visible, setVisible] = useState(true);
  const [minElapsed, setMinElapsed] = useState(false);

  const containerOpacity = useRef(new Animated.Value(1)).current;
  const emblemScale = useRef(new Animated.Value(0.85)).current;
  const emblemOpacity = useRef(new Animated.Value(0)).current;
  const arcRotate = useRef(new Animated.Value(0)).current;
  const dotPulse = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const timer = setTimeout(() => setMinElapsed(true), 900);

    Animated.parallel([
      Animated.spring(emblemScale, {
        toValue: 1,
        useNativeDriver: true,
        tension: 65,
        friction: 9,
      }),
      Animated.timing(emblemOpacity, {
        toValue: 1,
        duration: 380,
        useNativeDriver: true,
      }),
    ]).start();

    const spinLoop = Animated.loop(
      Animated.timing(arcRotate, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(dotPulse, { toValue: 1, duration: 550, useNativeDriver: true }),
        Animated.timing(dotPulse, { toValue: 0.35, duration: 550, useNativeDriver: true }),
      ])
    );

    spinLoop.start();
    pulseLoop.start();

    return () => {
      clearTimeout(timer);
      spinLoop.stop();
      pulseLoop.stop();
    };
  }, [emblemScale, emblemOpacity, arcRotate, dotPulse]);

  useEffect(() => {
    if (ready && minElapsed) {
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }).start(() => setVisible(false));
    }
  }, [ready, minElapsed, containerOpacity]);

  if (!visible) return null;

  const spin = arcRotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View style={[styles.overlay, { opacity: containerOpacity }]}>
      <StatusBar style="light" backgroundColor="#5B7F67" />

      <Animated.View
        style={[
          styles.emblemWrap,
          { opacity: emblemOpacity, transform: [{ scale: emblemScale }] },
        ]}
      >
        <Animated.View style={[styles.sweepingArc, { transform: [{ rotate: spin }] }]} />
        <View style={[styles.innerCircle, { overflow: 'hidden' }]}>
          <Image
            source={require('../../assets/mi_logo.png')}
            style={{ width: '100%', height: '100%' }}
            resizeMode="cover"
          />
        </View>
      </Animated.View>

      <Text style={styles.wordmark}>M. I. TRADERS</Text>
      <Text style={styles.subtitle}>WHOLESALE GROCERY STORE</Text>

      <View style={styles.loaderTrack}>
        <Animated.View style={[styles.loaderDot, { opacity: dotPulse }]} />
        <Animated.View style={[styles.loaderDot, { opacity: dotPulse }]} />
        <Animated.View style={[styles.loaderDot, { opacity: dotPulse }]} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#5B7F67',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
  },
  emblemWrap: {
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  sweepingArc: {
    position: 'absolute',
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 5,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    borderTopColor: '#E89B2D',
    borderRightColor: '#E89B2D',
  },
  innerCircle: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogram: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  wordmark: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 2.2,
  },
  subtitle: {
    color: '#F4D3A1',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
    marginTop: 6,
  },
  loaderTrack: {
    position: 'absolute',
    bottom: 54,
    flexDirection: 'row',
    gap: 8,
  },
  loaderDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E89B2D',
  },
});
