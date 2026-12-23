import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '../../src/theme';
import type { NotificationItem } from '../../types';

interface Props {
  visible: boolean;
  notifications: NotificationItem[];
  loading?: boolean;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenOrder?: (bookingRef: string) => void;
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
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

function extractBookingRef(message: string): string | null {
  const match = message.match(/\bBG-[A-Z0-9-]+\b/i);
  return match ? match[0] : null;
}

export function NotificationsSheet({
  visible,
  notifications,
  loading = false,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenOrder,
}: Props) {
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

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
    const bookingRef = extractBookingRef(item.message);
    if (bookingRef && onOpenOrder) {
      onClose();
      onOpenOrder(bookingRef);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <SafeAreaView
          edges={['bottom']}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}
        >
          <View style={styles.handle} />

          {/* Row 1: Title + Unread Pill + Close Button */}
          <View style={styles.headerRow1}>
            <View style={styles.headerLeft}>
              <Text
                style={styles.title}
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
              >
                Notifications
              </Text>
              {unreadCount > 0 && (
                <View style={styles.unreadPill}>
                  <Text
                    style={styles.unreadPillText}
                    maxFontSizeMultiplier={1.2}
                    numberOfLines={1}
                  >
                    {unreadCount} unread
                  </Text>
                </View>
              )}
            </View>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Close notifications"
            >
              <Ionicons name="close" size={20} color={THEME.charcoal} />
            </TouchableOpacity>
          </View>

          {/* Row 2: Filter Pills + Mark all read */}
          <View style={styles.headerRow2}>
            <View style={styles.filterGroup}>
              {(['all', 'unread'] as const).map((tab) => {
                const active = filter === tab;
                const label = tab === 'all' ? `All (${notifications.length})` : `Unread (${unreadCount})`;
                return (
                  <TouchableOpacity
                    key={tab}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setFilter(tab)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[styles.filterText, active && styles.filterTextActive]}
                      maxFontSizeMultiplier={1.2}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={[styles.markAllBtn, unreadCount === 0 && styles.markAllDisabled]}
              onPress={onMarkAllRead}
              disabled={unreadCount === 0}
              activeOpacity={0.75}
            >
              <Ionicons
                name="checkmark-done"
                size={15}
                color={unreadCount === 0 ? THEME.mutedText : '#3D5A45'}
              />
              <Text
                style={[styles.markAllText, unreadCount === 0 && { color: THEME.mutedText }]}
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
              >
                Mark all read
              </Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator color={THEME.pear} size="large" />
              <Text style={styles.emptySub}>Loading notifications...</Text>
            </View>
          ) : filtered.length === 0 ? (
            <View style={styles.centerState}>
              <View style={styles.emptyIconWrap}>
                <Ionicons name="checkmark-circle-outline" size={34} color={THEME.sageDeep} />
              </View>
              <Text style={styles.emptyTitle}>You're all caught up!</Text>
              <Text style={styles.emptySub}>
                {filter === 'unread'
                  ? 'No unread notifications right now.'
                  : 'Order updates and hub alerts will appear here.'}
              </Text>
            </View>
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.listContent}
              renderItem={({ item }) => {
                const visual = getCategoryVisual(item.title, item.message);
                const hasOrderRef = extractBookingRef(item.message) !== null;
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
                        <Text style={styles.rowTime} maxFontSizeMultiplier={1.2}>
                          {formatRelativeTime(item.createdAt)}
                        </Text>
                      </View>

                      <Text style={[styles.rowMsg, item.isRead && styles.rowMsgRead]}>
                        {item.message}
                      </Text>

                      {hasOrderRef && (
                        <Text style={styles.rowLink}>Tap to view order →</Text>
                      )}
                    </View>

                    {!item.isRead && <View style={styles.unreadDot} />}
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </SafeAreaView>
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
    backgroundColor: 'rgba(28, 25, 20, 0.54)',
  },
  sheet: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '78%',
    minHeight: 340,
    paddingHorizontal: 18,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: THEME.border,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 99,
    backgroundColor: THEME.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  headerRow1: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1E1B16',
    flexShrink: 1,
  },
  unreadPill: {
    flexShrink: 0,
    backgroundColor: '#FDF0D5',
    borderWidth: 1,
    borderColor: THEME.honeyBorder,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  unreadPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#9A5D08',
  },
  headerRow2: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  filterGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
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
  listContent: {
    gap: 10,
    paddingBottom: 16,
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
    gap: 3,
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
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 44,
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
