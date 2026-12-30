import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '../theme';

export type MobileToastTone = 'info' | 'success' | 'warning' | 'error';

export interface MobileToastItem {
  id: string;
  tone: MobileToastTone;
  title: string;
  body?: string;
  onPress?: () => void;
}

const TONE_VISUAL: Record<MobileToastTone, { icon: keyof typeof Ionicons.glyphMap; bg: string; fg: string }> = {
  success: { icon: 'checkmark-circle', bg: THEME.sageSoft, fg: THEME.sageDeep },
  info: { icon: 'notifications', bg: THEME.honeyLight, fg: THEME.pearText },
  warning: { icon: 'alert-circle', bg: THEME.honeyLight, fg: THEME.honeyText },
  error: { icon: 'close-circle', bg: THEME.tomatoSoft, fg: THEME.tomato },
};

export function NotificationToastHost({
  queue,
  onDismiss,
}: {
  queue: MobileToastItem[];
  onDismiss: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const active = queue[0] || null;
  const [rendered, setRendered] = useState<MobileToastItem | null>(null);

  const translateY = useRef(new Animated.Value(-90)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (active) {
      setRendered(active);
      translateY.setValue(-90);
      opacity.setValue(0);
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 0,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start();

      const timer = setTimeout(() => {
        onDismiss(active.id);
      }, 3800);
      return () => clearTimeout(timer);
    } else if (rendered) {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: -90,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setRendered(null);
      });
    }
  }, [active?.id]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gs) => gs.dy < -8 && Math.abs(gs.dy) > Math.abs(gs.dx),
        onPanResponderMove: (_evt, gs) => {
          if (gs.dy < 0) translateY.setValue(gs.dy);
        },
        onPanResponderRelease: (_evt, gs) => {
          if (gs.dy < -28 || gs.vy < -0.5) {
            if (rendered) onDismiss(rendered.id);
          } else {
            Animated.timing(translateY, {
              toValue: 0,
              duration: 160,
              useNativeDriver: true,
            }).start();
          }
        },
      }),
    [rendered, onDismiss, translateY]
  );

  if (!rendered) return null;

  const vis = TONE_VISUAL[rendered.tone] || TONE_VISUAL.info;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.hostWrap,
        { top: Math.max(insets.top, 12) + 8 },
      ]}
    >
      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.toastCard,
          {
            opacity,
            transform: [{ translateY }],
          },
        ]}
      >
        <Pressable
          style={styles.toastInner}
          onPress={() => {
            if (rendered.onPress) rendered.onPress();
            onDismiss(rendered.id);
          }}
        >
          <View style={[styles.iconBox, { backgroundColor: vis.bg }]}>
            <Ionicons name={vis.icon} size={18} color={vis.fg} />
          </View>
          <View style={styles.textWrap}>
            <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.15}>
              {rendered.title}
            </Text>
            {!!rendered.body && (
              <Text style={styles.body} numberOfLines={2} maxFontSizeMultiplier={1.15}>
                {rendered.body}
              </Text>
            )}
          </View>
          <TouchableOpacity
            onPress={() => onDismiss(rendered.id)}
            hitSlop={8}
            style={styles.closeBtn}
            accessibilityLabel="Dismiss notification toast"
          >
            <Ionicons name="close" size={16} color={THEME.mutedText} />
          </TouchableOpacity>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hostWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 999,
    elevation: 20,
  },
  toastCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.border,
    shadowColor: '#1E1B16',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  toastInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13.5,
    fontWeight: '800',
    color: THEME.charcoal,
  },
  body: {
    fontSize: 12,
    color: THEME.mutedText,
    lineHeight: 16,
  },
  closeBtn: {
    padding: 4,
    flexShrink: 0,
  },
});
