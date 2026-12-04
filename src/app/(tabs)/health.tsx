import { useFocusEffect } from 'expo-router';
import { CalendarDays, ChevronRight, FileText, FlaskConical, Stethoscope } from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { consult } from '@/lib/consult/api';
import { formatPaise, formatRupees } from '@/lib/consult/format';
import { bookingTotalPaise } from '@/lib/consult/price';
import { statusInfo, toneColors } from '@/lib/consult/status';
import { formatIstDateTime } from '@/lib/consult/time';
import type { BookingView } from '@/lib/consult/types';
import { useFeatures } from '@/lib/features';
import { formatSlotDate } from '@/lib/lab/bookings';
import { getLabStatusDisplay } from '@/lib/lab/status';
import { bookingsApi } from '@/lib/tests/api';
import type { TestBooking } from '@/lib/tests/types';
import { humanize } from '@/lib/labels';
import { pushOnce } from '@/lib/navigation';

export default function HealthScreen() {
  const insets = useSafeAreaInsets();
  // Dark launch: while consult is off for this person the tab is lab records only.
  const consultOn = useFeatures().consult;
  const [picked, setTab] = useState<'consultations' | 'tests'>('consultations');
  const tab = consultOn ? picked : 'tests';

  const [consultations, setConsultations] = useState<BookingView[]>([]);
  const [testBookings, setTestBookings] = useState<TestBooking[]>([]);
  // The full-screen spinner is for the first load only: returning to the tab refreshes in place,
  // so the list and its scroll position stay put.
  const [loading, setLoading] = useState(true);
  const loadedOnce = useRef(false);

  const fetchData = useCallback(async () => {
    const first = !loadedOnce.current;
    try {
      if (first) setLoading(true);
      // A failed refresh keeps what is on screen (null = keep); only a first load falls back to empty.
      const [cons, tests] = await Promise.all([
        consultOn ? consult.bookings().catch(() => (first ? [] : null)) : Promise.resolve([]),
        bookingsApi.list().catch(() => (first ? [] : null)),
      ]);
      if (cons) setConsultations(cons);
      if (tests) setTestBookings(tests);
      loadedOnce.current = true;
    } finally {
      if (first) setLoading(false);
    }
  }, [consultOn]);

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData]),
  );

  // The download URL needs the sign-in header, which a browser does not send; the viewer uses a signed link.
  const handleDownloadReport = (reportId: string) => {
    pushOnce({ pathname: '/records/report/[id]' as any, params: { id: reportId } });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Health Records</Text>
        <Text style={styles.headerSub}>{consultOn ? 'Prescriptions, consultations & certified lab reports' : 'Your lab test bookings and certified reports'}</Text>
      </View>

      {/* Segmented Control */}
      {consultOn ? (
      <View style={styles.tabBar} accessibilityRole="tablist">
        <Pressable
          style={[styles.tabBtn, tab === 'consultations' && styles.tabBtnActive]}
          onPress={() => setTab('consultations')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'consultations' }}
          accessibilityLabel={`Consultations, ${consultations.length}`}>
          <Stethoscope size={16} color={tab === 'consultations' ? Colors.onPrimary : Colors.mutedForeground} />
          <Text style={[styles.tabText, tab === 'consultations' && styles.tabTextActive]}>
            Consultations ({consultations.length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.tabBtn, tab === 'tests' && styles.tabBtnActive]}
          onPress={() => setTab('tests')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'tests' }}
          accessibilityLabel={`Lab tests, ${testBookings.length}`}>
          <FlaskConical size={16} color={tab === 'tests' ? Colors.onPrimary : Colors.mutedForeground} />
          <Text style={[styles.tabText, tab === 'tests' && styles.tabTextActive]}>
            Lab Tests ({testBookings.length})
          </Text>
        </Pressable>
      </View>
      ) : null}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.loadingText}>Loading health records...</Text>
        </View>
      ) : tab === 'consultations' ? (
        consultations.length === 0 ? (
          <View style={styles.emptyBox}>
            <Stethoscope size={44} color={Colors.primary} style={styles.emptyIcon} />
            <Text style={styles.emptyTitle}>No consultations yet</Text>
            <Text style={styles.emptySub}>
              Schedule a video consultation with verified specialists. Your digital prescriptions will be saved here.
            </Text>
            <Pressable
              style={styles.actionBtn}
              onPress={() => pushOnce('/(tabs)/doctors')}
              accessibilityRole="button">
              <Text style={styles.actionBtnText}>Find a Doctor</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={consultations}
            keyExtractor={(c) => c.consultationId}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const status = statusInfo(item.status) ?? { label: humanize(item.status), tone: 'muted' as const };
              const when = formatIstDateTime(item.startsAt);
              return (
              <Pressable
                style={styles.card}
                onPress={() => pushOnce({ pathname: '/consult/booking/[id]', params: { id: item.consultationId } })}
                accessibilityRole="button"
                accessibilityLabel={`${item.doctorName}, ${item.specialty}, ${when} Indian time, ${status.label}`}
                accessibilityHint="Opens the consultation and prescription">
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.doctorName}>{item.doctorName}</Text>
                    <Text style={styles.specialty}>{item.specialty}</Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: toneColors[status.tone].bg }]}>
                    <Text style={[styles.statusPillText, { color: toneColors[status.tone].fg }]}>{status.label}</Text>
                  </View>
                </View>

                <View style={styles.timeRow}>
                  <CalendarDays size={14} color={Colors.mutedForeground} />
                  <Text style={styles.timeText}>{when} (Indian time)</Text>
                </View>

                <View style={styles.cardBottom}>
                  <Text style={styles.feeText}>{formatPaise(bookingTotalPaise(item))}</Text>
                  <View style={styles.linkRow}>
                    <Text style={styles.viewLink}>View Details & Prescription</Text>
                    <ChevronRight size={16} color={Colors.primary} />
                  </View>
                </View>
              </Pressable>
              );
            }}
          />
        )
      ) : testBookings.length === 0 ? (
        <View style={styles.emptyBox}>
          <FlaskConical size={44} color={Colors.primary} style={styles.emptyIcon} />
          <Text style={styles.emptyTitle}>No lab tests booked</Text>
          <Text style={styles.emptySub}>
            Book at-home diagnostic blood tests and full-body health checkup packages.
          </Text>
          <Pressable
            style={styles.actionBtn}
            onPress={() => pushOnce({ pathname: '/tests/explore', params: { segment: 'tests' } })}
            accessibilityRole="button">
            <Text style={styles.actionBtnText}>Explore Lab Tests</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={testBookings}
          keyExtractor={(b) => b.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const status = getLabStatusDisplay(item.status, undefined, item.partnerStatus);
            return (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.doctorName}>Home Sample Collection</Text>
                  <View style={styles.timeRow}>
                    <CalendarDays size={14} color={Colors.mutedForeground} />
                    <Text style={styles.specialty}>
                      {formatSlotDate(item.slotDate)} • {item.slotTime}
                    </Text>
                  </View>
                </View>
                <View style={[styles.statusPill, { backgroundColor: toneColors[status.tone].bg }]}>
                  <Text style={[styles.statusPillText, { color: toneColors[status.tone].fg }]}>{status.label}</Text>
                </View>
              </View>

              <View style={styles.testList}>
                {item.items?.map((t) => (
                  <Text key={t.id} style={styles.testItem}>
                    • {t.testName} ({t.patient?.name || 'Self'})
                  </Text>
                ))}
              </View>

              {item.reports && item.reports.length > 0 && (
                <View style={styles.reportRow}>
                  {item.reports.map((rep) => (
                    <Pressable
                      key={rep.id}
                      style={styles.pdfBtn}
                      onPress={() => handleDownloadReport(rep.id)}
                      accessibilityRole="button">
                      <FileText size={16} color={Colors.primary} />
                      <Text style={styles.pdfBtnText}>Download Official Lab Report (PDF)</Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <View style={styles.cardBottom}>
                <Text style={styles.feeText}>{formatRupees(item.finalAmount)}</Text>
                <Pressable
                  style={styles.linkRow}
                  onPress={() => pushOnce('/tests/bookings')}
                  accessibilityRole="link"
                  hitSlop={12}>
                  <Text style={styles.viewLink}>Track Order</Text>
                  <ChevronRight size={16} color={Colors.primary} />
                </Pressable>
              </View>
            </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  headerSub: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.mutedForeground,
    marginTop: 2,
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: Colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    gap: 10,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.cardMuted,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    fontSize: 13,
    fontFamily: Fonts.semibold,
    color: Colors.mutedForeground,
  },
  tabTextActive: {
    color: '#fff',
    fontFamily: Fonts.bold,
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  doctorName: {
    fontSize: 16,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  specialty: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.mutedForeground,
    marginTop: 2,
  },
  statusPill: {
    backgroundColor: Colors.primarySubtle,
    borderRadius: Radius.xs,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  timeText: {
    fontSize: 13,
    color: Colors.foreground,
    fontFamily: Fonts.medium,
  },
  testList: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  testItem: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.foreground,
    lineHeight: 18,
  },
  reportRow: {
    marginTop: 10,
  },
  pdfBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    backgroundColor: Colors.primarySubtle,
    borderRadius: Radius.sm,
    paddingVertical: 8,
    alignItems: 'center',
    marginTop: 4,
  },
  pdfBtnText: {
    fontSize: 12,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  feeText: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  viewLink: {
    fontSize: 13,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  loadingText: {
    marginTop: 10,
    fontFamily: Fonts.regular, fontSize: 14,
    color: Colors.mutedForeground,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  emptyIcon: {
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginTop: 14,
  },
  emptySub: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.mutedForeground,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  actionBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 24,
    paddingVertical: 12,
    marginTop: 20,
  },
  actionBtnText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
});
