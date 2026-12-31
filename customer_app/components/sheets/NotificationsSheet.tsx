import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '../../src/theme';
import { useLanguage } from '../../src/i18n/LanguageContext';
import type { NotificationItem } from '../../types';

interface Props {
  visible: boolean;
  notifications: NotificationItem[];
  loading?: boolean;
  onRefresh?: () => void;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenOrder?: (ref: string) => void;
}

function formatRelativeTime(iso: string): string {
  const norm = iso.includes('T') ? (iso.endsWith('Z') ? iso : `${iso}Z`) : `${iso.replace(' ', 'T')}Z`;
  const ts = new Date(norm).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function getCategoryVisual(title: string, message: string): {
  icon: keyof typeof Ionicons.glyphMap;
  bg: string;
  fg: string;
} {
  const text = `${title} ${message}`.toLowerCase();
  if (text.includes('reject') || text.includes('conflict') || text.includes('cancel') || text.includes('complaint')) {
    return { icon: 'alert-circle', bg: THEME.tomatoSoft, fg: THEME.tomato };
  }
  if (text.includes('delivery') || text.includes('dispatch') || text.includes('transit') || text.includes('vehicle')) {
    return { icon: 'car', bg: THEME.honeyLight, fg: THEME.honeyText };
  }
  if (text.includes('accept') || text.includes('confirm') || text.includes('book') || text.includes('deliver')) {
    return { icon: 'bag-check', bg: THEME.sageSoft, fg: THEME.sageDeep };
  }
  return { icon: 'notifications', bg: THEME.honeyLight, fg: THEME.pearText };
}

function extractRefCode(title: string, message: string): string | null {
  const text = `${title} ${message}`;
  const match = text.match(/\b(CMP-[A-Z0-9-]+|BG-[A-Z0-9-]+|INV-[A-Z0-9-]+)\b/i);
  return match ? match[0].toUpperCase() : null;
}

function extractStatusPill(message: string): { label: string; bg: string; fg: string } | null {
  if (/\bRESOLVED\b/i.test(message)) {
    return { label: 'Resolved', bg: THEME.sageSoft, fg: THEME.sageDeep };
  }
  if (/\bIN_REVIEW\b/i.test(message)) {
    return { label: 'In Review', bg: THEME.honeyLight, fg: THEME.honeyText };
  }
  if (/\bESCALATED\b/i.test(message)) {
    return { label: 'Escalated', bg: THEME.tomatoSoft, fg: THEME.tomato };
  }
  if (/\bOPEN\b/i.test(message)) {
    return { label: 'Open', bg: THEME.honeyLight, fg: THEME.pearText };
  }
  return null;
}

function cleanNotificationCopy(message: string): string {
  return message
    .replace(/\b(Godown Admin|godown admin)\b/g, 'Hub Admin')
    .replace(/\bRESOLVED\b/g, 'Resolved')
    .replace(/\bIN_REVIEW\b/g, 'In Review')
    .replace(/\bESCALATED\b/g, 'Escalated')
    .replace(/\bOPEN\b/g, 'Open');
}

export function NotificationsSheet({
  visible,
  notifications,
  loading = false,
  onRefresh,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenOrder,
}: Props) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [rendered, setRendered] = useState(visible);
  const [refreshing, setRefreshing] = useState(false);

  const sheetHeight = Math.round(Math.min(windowHeight * 0.78, windowHeight - insets.top - 52));
  const translateY = useRef(new Animated.Value(sheetHeight)).current;
  const scrimOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setRendered(true);
      translateY.setValue(sheetHeight);
      scrimOpacity.setValue(0);
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(scrimOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (rendered) {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: sheetHeight,
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(scrimOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setRendered(false);
      });
    }
  }, [visible, sheetHeight, rendered, translateY, scrimOpacity]);

  // Swipe-to-dismiss strictly on the top drag handle + header bar (never wrapping FlatList)
  const dragPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gs) => gs.dy > 8 && Math.abs(gs.dy) > Math.abs(gs.dx),
        onPanResponderMove: (_evt, gs) => {
          if (gs.dy > 0) {
            translateY.setValue(gs.dy);
          }
        },
        onPanResponderRelease: (_evt, gs) => {
          if (gs.dy > 120 || gs.vy > 0.8) {
            onClose();
          } else {
            Animated.timing(translateY, {
              toValue: 0,
              duration: 180,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }).start();
          }
        },
      }),
    [onClose, translateY]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const filtered = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications),
    [notifications, filter]
  );

  const handlePressRow = (item: NotificationItem) => {
    if (!item.isRead) {
      onMarkRead(item.id);
    }
    const refCode = extractRefCode(item.title, item.message);
    if (refCode && onOpenOrder) {
      onClose();
      onOpenOrder(refCode);
    }
  };

  const handlePullRefresh = () => {
    if (!onRefresh) return;
    setRefreshing(true);
    onRefresh();
    setTimeout(() => setRefreshing(false), 600);
  };

  if (!rendered) return null;

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        {/* Layer 1: Backdrop behind sheet */}
        <Animated.View style={[styles.backdrop, { opacity: scrimOpacity }]}>
          <Pressable style={StyleSheet.absoluteFillObject} onPress={onClose} />
        </Animated.View>

        {/* Layer 2: Fixed-height Responsive Sheet animated via translateY */}
        <Animated.View
          style={[
            styles.sheet,
            {
              height: sheetHeight,
              transform: [{ translateY }],
            },
          ]}
        >
          {/* Swipe-to-dismiss strictly on handle + header */}
          <View {...dragPanResponder.panHandlers}>
            <View style={styles.handleHitArea}>
              <View style={styles.handle} />
            </View>

            {/* Single-row header: never wraps "Notifications" */}
            <View style={styles.headerRow1}>
              <Text
                style={styles.title}
                numberOfLines={1}
                ellipsizeMode="tail"
                maxFontSizeMultiplier={1.15}
              >
                {t('notifications.title')}
              </Text>

              <View style={styles.headerActions}>
                <TouchableOpacity
                  style={[styles.markAllBtn, unreadCount === 0 && styles.markAllDisabled]}
                  onPress={onMarkAllRead}
                  disabled={unreadCount === 0}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name="checkmark-done"
                    size={14}
                    color={unreadCount === 0 ? THEME.mutedText : '#3D5A45'}
                  />
                  <Text
                    style={[styles.markAllText, unreadCount === 0 && { color: THEME.mutedText }]}
                    maxFontSizeMultiplier={1.15}
                    numberOfLines={1}
                  >
                    {t('common.markAllRead')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={onClose}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close notifications"
                >
                  <Ionicons name="close" size={20} color={THEME.charcoal} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Filter Pills */}
            <View style={styles.filterGroup}>
              {(['all', 'unread'] as const).map((tab) => {
                const active = filter === tab;
                const label =
                  tab === 'all'
                    ? `${t('common.all')} (${notifications.length})`
                    : `${t('common.unread')} (${unreadCount})`;
                return (
                  <TouchableOpacity
                    key={tab}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setFilter(tab)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[styles.filterText, active && styles.filterTextActive]}
                      maxFontSizeMultiplier={1.15}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Body: flex: 1 so scrolling works seamlessly and height never jumps */}
          <View style={styles.bodyWrap}>
            {loading && notifications.length === 0 ? (
              <View style={styles.centerState}>
                <ActivityIndicator color={THEME.pear} size="large" />
                <Text style={styles.emptySub}>Loading notifications...</Text>
              </View>
            ) : filtered.length === 0 ? (
              <View style={styles.centerState}>
                <View style={styles.emptyIconWrap}>
                  <Ionicons name="checkmark-circle-outline" size={34} color={THEME.sageDeep} />
                </View>
                <Text style={styles.emptyTitle}>{t('notifications.allCaughtUp')}</Text>
                <Text style={styles.emptySub}>
                  {filter === 'unread'
                    ? t('notifications.noUnread')
                    : 'Order updates and hub alerts will appear here.'}
                </Text>
              </View>
            ) : (
              <FlatList
                data={filtered}
                keyExtractor={(item) => item.id}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                refreshControl={
                  onRefresh ? (
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={handlePullRefresh}
                      tintColor={THEME.pear}
                      colors={[THEME.pear]}
                    />
                  ) : undefined
                }
                contentContainerStyle={[
                  styles.listContent,
                  { paddingBottom: Math.max(insets.bottom, 16) + 12 },
                ]}
                renderItem={({ item }) => {
                  const visual = getCategoryVisual(item.title, item.message);
                  const refCode = extractRefCode(item.title, item.message);
                  const statusPill = extractStatusPill(item.message);
                  const cleanMsg = cleanNotificationCopy(item.message);
                  return (
                    <TouchableOpacity
                      style={[styles.row, !item.isRead && styles.rowUnread]}
                      onPress={() => handlePressRow(item)}
                      activeOpacity={0.78}
                    >
                      <View style={[styles.iconBadge, { backgroundColor: visual.bg }]}>
                        <Ionicons name={visual.icon} size={18} color={visual.fg} />
                      </View>

                      <View style={styles.rowBody}>
                        <View style={styles.rowTop}>
                          <Text
                            style={[styles.rowTitle, item.isRead && styles.rowTitleRead]}
                            numberOfLines={1}
                          >
                            {item.title}
                          </Text>
                          <Text style={styles.rowTime} maxFontSizeMultiplier={1.15}>
                            {formatRelativeTime(item.createdAt)}
                          </Text>
                        </View>

                        {(refCode || statusPill) && (
                          <View style={styles.metaChipsRow}>
                            {refCode && (
                              <View style={styles.refChip}>
                                <Text style={styles.refChipText}>{refCode}</Text>
                              </View>
                            )}
                            {statusPill && (
                              <View style={[styles.statusChip, { backgroundColor: statusPill.bg }]}>
                                <Text style={[styles.statusChipText, { color: statusPill.fg }]}>
                                  {statusPill.label}
                                </Text>
                              </View>
                            )}
                          </View>
                        )}

                        <Text style={[styles.rowMsg, item.isRead && styles.rowMsgRead]}>
                          {cleanMsg}
                        </Text>

                        {refCode && (
                          <Text style={styles.rowLink}>Tap to view details →</Text>
                        )}
                      </View>

                      {!item.isRead && <View style={styles.unreadDot} />}
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 32, 0.48)',
  },
  sheet: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    paddingHorizontal: 18,
    borderTopWidth: 1,
    borderColor: THEME.border,
  },
  handleHitArea: {
    paddingTop: 10,
    paddingBottom: 8,
    alignItems: 'center',
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 99,
    backgroundColor: THEME.border,
  },
  headerRow1: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  title: {
    flex: 1,
    fontSize: 19,
    fontWeight: '700',
    color: '#1E1B16',
  },
  headerActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  markAllBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E8EFE9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  markAllDisabled: {
    backgroundColor: THEME.surfaceMuted,
  },
  markAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3D5A45',
  },
  closeBtn: {
    width: 36,
    height: 36,
    flexShrink: 0,
    borderRadius: 999,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPill: {
    flexShrink: 0,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  filterPillActive: {
    backgroundColor: THEME.pear,
    borderColor: THEME.pear,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.mutedText,
  },
  filterTextActive: {
    color: THEME.pearText,
    fontWeight: '800',
  },
  bodyWrap: {
    flex: 1,
  },
  listContent: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: THEME.cardBg,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.border,
    minHeight: 60,
  },
  rowUnread: {
    backgroundColor: '#FFFFFF',
    borderColor: THEME.honeyBorder,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  rowBody: {
    flex: 1,
    gap: 4,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: THEME.charcoal,
  },
  rowTitleRead: {
    fontWeight: '700',
    color: THEME.mutedText,
  },
  rowTime: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.mutedText,
  },
  metaChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  refChip: {
    backgroundColor: THEME.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  refChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: THEME.mutedText,
  },
  statusChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusChipText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  rowMsg: {
    fontSize: 12.5,
    lineHeight: 18,
    color: THEME.charcoal,
  },
  rowMsgRead: {
    color: THEME.mutedText,
  },
  rowLink: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.sageDeep,
    marginTop: 2,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 99,
    backgroundColor: THEME.pear,
    marginTop: 6,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    gap: 8,
  },
  emptyIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 99,
    backgroundColor: THEME.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.charcoal,
  },
  emptySub: {
    fontSize: 13,
    color: THEME.mutedText,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
});
