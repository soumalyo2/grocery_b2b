import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LAYOUT, THEME } from '../../src/theme';
import { customerApi } from '../../services/api';
import type { Booking, Complaint } from '../../types';

interface Props {
  token: string;
  booking: Booking | null;
  complaints: Complaint[];
  onClose: () => void;
  onUpdated: () => void;
}

const CATEGORIES = ['SHORTAGE', 'DAMAGED_GOODS', 'INCORRECT_ITEMS', 'OTHER'] as const;

export function formatComplaintStatusLabel(status: string): string {
  switch (status) {
    case 'OPEN':
      return 'Open';
    case 'IN_REVIEW':
      return 'In Review';
    case 'ESCALATED':
      return 'Escalated';
    case 'RESOLVED':
      return 'Resolved';
    default:
      return status;
  }
}

export function formatComplaintCategoryLabel(cat: string): string {
  switch (cat) {
    case 'SHORTAGE':
      return 'Shortage';
    case 'DAMAGED_GOODS':
      return 'Damaged Goods';
    case 'INCORRECT_ITEMS':
      return 'Incorrect Items';
    default:
      return 'Other';
  }
}

export function ComplaintThreadSheet({
  token,
  booking,
  complaints,
  onClose,
  onUpdated,
}: Props) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'list' | 'new' | 'thread'>('new');
  const [activeComplaint, setActiveComplaint] = useState<Complaint | null>(null);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('SHORTAGE');
  const [qty, setQty] = useState('');
  const [desc, setDesc] = useState('');
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!booking) return;
    if (complaints.length > 0) {
      setActiveComplaint(complaints[0]);
      setMode('thread');
    } else {
      setActiveComplaint(null);
      setMode('new');
    }
    setReplyText('');
    setDesc('');
    setQty('');
  }, [booking, complaints.length]);

  useEffect(() => {
    if (activeComplaint) {
      const refreshed = complaints.find((c) => c.id === activeComplaint.id);
      if (refreshed) setActiveComplaint(refreshed);
    }
  }, [complaints, activeComplaint?.id]);

  if (!booking) return null;

  const handleCreate = async () => {
    if (desc.trim().length < 5) {
      Alert.alert('Details Required', 'Please describe the issue (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await customerApi.createComplaint(token, {
        bookingId: booking.id,
        category,
        description: desc.trim(),
        affectedQuantity: qty.trim() || null,
      });
      setDesc('');
      setQty('');
      setActiveComplaint(res.complaint);
      setMode('thread');
      onUpdated();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not submit complaint');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async () => {
    if (!activeComplaint || !replyText.trim()) return;
    setSubmitting(true);
    try {
      const res = await customerApi.sendComplaintMessage(token, activeComplaint.id, replyText.trim());
      setReplyText('');
      setActiveComplaint(res.complaint);
      onUpdated();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not send message');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={booking !== null} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 18) }]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Order Support · {booking.bookingNumber}</Text>
              <Text style={styles.sub}>{booking.locationName}</Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color={THEME.charcoal} />
            </TouchableOpacity>
          </View>

          {complaints.length > 0 && (
            <View style={styles.tabRow}>
              <TouchableOpacity
                style={[styles.tabPill, mode !== 'new' && styles.tabPillActive]}
                onPress={() => {
                  if (!activeComplaint) setActiveComplaint(complaints[0]);
                  setMode(complaints.length > 1 && mode === 'thread' ? 'list' : 'thread');
                }}
              >
                <Text style={[styles.tabText, mode !== 'new' && styles.tabTextActive]}>
                  Active Thread ({complaints.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabPill, mode === 'new' && styles.tabPillActive]}
                onPress={() => setMode('new')}
              >
                <Text style={[styles.tabText, mode === 'new' && styles.tabTextActive]}>
                  + New Issue
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {mode === 'new' ? (
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>Issue Category</Text>
              <View style={styles.catRow}>
                {CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.catPill, category === cat && styles.catPillActive]}
                    onPress={() => setCategory(cat)}
                  >
                    <Text style={[styles.catText, category === cat && styles.catTextActive]}>
                      {formatComplaintCategoryLabel(cat)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Affected Quantity (Optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 2 Bags, 1 Tin"
                placeholderTextColor="#6B7280"
                value={qty}
                onChangeText={setQty}
              />

              <Text style={styles.label}>Describe the Issue *</Text>
              <TextInput
                style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
                placeholder="Describe shortage, damaged goods, or billing issue..."
                placeholderTextColor="#6B7280"
                value={desc}
                onChangeText={setDesc}
                multiline
              />

              <TouchableOpacity
                style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
                onPress={handleCreate}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color={THEME.pearText} />
                ) : (
                  <Text style={styles.submitText}>Submit Complaint & Open Chat</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          ) : mode === 'list' ? (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {complaints.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={styles.listCard}
                  onPress={() => {
                    setActiveComplaint(c);
                    setMode('thread');
                  }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={{ fontWeight: '800', color: THEME.charcoal }}>
                      {formatComplaintCategoryLabel(c.category)}
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: THEME.sageDeep }}>
                      {formatComplaintStatusLabel(c.status)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12.5, color: THEME.mutedText }} numberOfLines={2}>
                    {c.latestAdminResponse || c.description}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : (
            activeComplaint && (
              <View style={{ flex: 1 }}>
                <View style={styles.threadMeta}>
                  <Text style={styles.threadMetaCat}>
                    {formatComplaintCategoryLabel(activeComplaint.category)}
                    {activeComplaint.affectedQuantity ? ` · ${activeComplaint.affectedQuantity}` : ''}
                  </Text>
                  <View style={styles.statusBadge}>
                    <Text style={styles.statusBadgeText}>
                      {formatComplaintStatusLabel(activeComplaint.status)}
                    </Text>
                  </View>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.chatScroll}
                  keyboardShouldPersistTaps="handled"
                >
                  {(activeComplaint.messages && activeComplaint.messages.length > 0
                    ? activeComplaint.messages
                    : [
                        {
                          id: 'init',
                          senderRole: 'CUSTOMER' as const,
                          senderName: 'You',
                          message: activeComplaint.description,
                          statusChangeTo: null,
                          createdAt: activeComplaint.createdAt,
                        },
                      ]
                  ).map((m) => {
                    const isCustomer = m.senderRole === 'CUSTOMER';
                    return (
                      <View
                        key={m.id}
                        style={[
                          styles.bubble,
                          isCustomer ? styles.bubbleCustomer : styles.bubbleSupport,
                        ]}
                      >
                        <View style={styles.bubbleHead}>
                          <Text style={styles.bubbleSender}>
                            {isCustomer ? 'You' : m.senderRole === 'SUPER_ADMIN' ? 'Super Admin' : 'Hub Support'}
                          </Text>
                          <Text style={styles.bubbleTime}>
                            {new Date(m.createdAt).toLocaleTimeString('en-IN', {
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </Text>
                        </View>
                        <Text style={styles.bubbleText}>{m.message}</Text>
                        {m.statusChangeTo && (
                          <Text style={styles.statusTag}>
                            Status → {formatComplaintStatusLabel(m.statusChangeTo)}
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </ScrollView>

                {activeComplaint.status === 'RESOLVED' ? (
                  <View style={styles.closedBanner}>
                    <Text style={styles.closedText}>
                      This complaint is marked Resolved. Tap "+ New Issue" if you need more help.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.replyBar}>
                    <TextInput
                      style={styles.replyInput}
                      placeholder="Write a reply to hub support..."
                      placeholderTextColor="#6B7280"
                      value={replyText}
                      onChangeText={setReplyText}
                    />
                    <TouchableOpacity
                      style={[styles.sendBtn, (!replyText.trim() || submitting) && { opacity: 0.5 }]}
                      onPress={handleSendReply}
                      disabled={!replyText.trim() || submitting}
                    >
                      <Ionicons name="send" size={16} color={THEME.pearText} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(28, 25, 20, 0.54)' },
  sheet: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '86%',
    minHeight: 420,
    paddingHorizontal: 18,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: THEME.border,
  },
  handle: { width: 44, height: 4, borderRadius: 99, backgroundColor: THEME.border, alignSelf: 'center', marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '800', color: THEME.charcoal },
  sub: { fontSize: 12, color: THEME.sageDeep, fontWeight: '600', marginTop: 1 },
  closeBtn: {
    width: LAYOUT.minTouch,
    height: LAYOUT.minTouch,
    borderRadius: 99,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  tabPillActive: { backgroundColor: THEME.pear, borderColor: THEME.pear },
  tabText: { fontSize: 12, fontWeight: '700', color: THEME.mutedText },
  tabTextActive: { color: THEME.pearText, fontWeight: '800' },
  label: { fontSize: 12, fontWeight: '700', color: '#1F2929', marginTop: 8, marginBottom: 6 },
  catRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catPill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  catPillActive: { backgroundColor: THEME.forest, borderColor: THEME.forest },
  catText: { fontSize: 12, fontWeight: '700', color: THEME.charcoal },
  catTextActive: { color: '#FFFFFF' },
  input: {
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1F2929',
  },
  submitBtn: {
    backgroundColor: THEME.pear,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 10,
  },
  submitText: { color: THEME.pearText, fontWeight: '800', fontSize: 14 },
  listCard: {
    backgroundColor: THEME.cardBg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  threadMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: THEME.cardBg,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.border,
    marginBottom: 10,
  },
  threadMetaCat: { fontSize: 12.5, fontWeight: '700', color: THEME.charcoal, flex: 1 },
  statusBadge: { backgroundColor: THEME.sageSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  statusBadgeText: { fontSize: 11, fontWeight: '800', color: THEME.sageDeep },
  chatScroll: { gap: 8, paddingBottom: 12 },
  bubble: { borderRadius: 14, padding: 10, maxWidth: '86%', borderWidth: 1 },
  bubbleCustomer: { alignSelf: 'flex-end', backgroundColor: THEME.honeyLight, borderColor: THEME.honeyBorder },
  bubbleSupport: { alignSelf: 'flex-start', backgroundColor: THEME.sageSoft, borderColor: THEME.sageLight },
  bubbleHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 3 },
  bubbleSender: { fontSize: 10.5, fontWeight: '800', color: THEME.charcoal },
  bubbleTime: { fontSize: 10, color: THEME.mutedText },
  bubbleText: { fontSize: 13, color: '#1F2929', lineHeight: 18 },
  statusTag: { fontSize: 10.5, fontWeight: '700', color: THEME.sageDeep, marginTop: 4 },
  closedBanner: {
    backgroundColor: THEME.surfaceMuted,
    padding: 10,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  closedText: { fontSize: 12, color: THEME.mutedText, fontWeight: '600', textAlign: 'center' },
  replyBar: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: THEME.border },
  replyInput: {
    flex: 1,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: '#1F2929',
  },
  sendBtn: {
    width: LAYOUT.minTouch,
    height: LAYOUT.minTouch,
    borderRadius: 12,
    backgroundColor: THEME.pear,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
