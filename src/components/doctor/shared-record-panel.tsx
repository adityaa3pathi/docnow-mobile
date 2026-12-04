import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { PrescriptionView } from '@/components/consult/prescription-view';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { RecordVitalsSection } from '@/components/vitals/record-vitals-section';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { doctor as doctorApi, friendlyError } from '@/lib/consult/api';
import { closedMessage, sizeLabel } from '@/lib/consult/records';
import { formatIstDateTime, formatIstDay } from '@/lib/consult/time';
import type { SharedFile, SharedItemKind, SharedPastConsultation, SharedRecord } from '@/lib/consult/types';
import { reportsApi } from '@/lib/tests/api';
import type { RecordVitals } from '@/lib/vitals';
import { followUpLine } from '@/lib/consult/followUp';

type Tab = 'reports' | 'visits' | 'files' | 'vitals';

function ItemButton({ label, detail, busy, onPress, testID }: { label: string; detail: string; busy: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      style={[styles.item, busy && styles.dim]}
      onPress={onPress}
      disabled={busy}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Open ${label}, ${detail}`}
      accessibilityState={{ busy, disabled: busy }}>
      {busy ? <ActivityIndicator color={Colors.primary} /> : <Text style={styles.itemIcon}>📄</Text>}
      <Text style={styles.itemName} numberOfLines={1}>{label}</Text>
      <Text style={styles.small}>{detail}</Text>
    </Pressable>
  );
}

/** All of them, not just the latest ones the server sent (the tab says "latest N of M" inside). */
const vitalsCount = (v: RecordVitals) => (v.totals ? v.totals.bp + v.totals.sugar + v.totals.periods : v.bp.length + v.sugar.length + v.periods.length);

const fileDetail = (f: SharedFile) => `${formatIstDay(f.uploadedAt)} · ${sizeLabel(f.sizeBytes)}`;

function PastVisit({ visit, opening, open }: { visit: SharedPastConsultation; opening: string | null; open: (kind: SharedItemKind, id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const n = visit.note;
  const lines = n ? ([['Complaints', n.complaints], ['Findings', n.findings], ['Diagnosis', n.diagnosis], ['Advice', n.advice]] as const).filter(([, v]) => !!v) : [];
  return (
    <View style={styles.visit}>
      <Pressable
        onPress={() => setExpanded((x) => !x)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${formatIstDay(visit.startsAt)}, ${visit.doctorName}, ${visit.specialty}${n?.diagnosis ? `, ${n.diagnosis}` : ''}`}>
        <Text style={styles.itemName}>{formatIstDay(visit.startsAt)} · {visit.doctorName}</Text>
        <Text style={styles.small}>{visit.specialty}{n?.diagnosis ? ` · ${n.diagnosis}` : ''}  {expanded ? '▲' : '▼'}</Text>
      </Pressable>
      {expanded ? (
        <View style={styles.visitBody}>
          {lines.length ? (
            lines.map(([k, v]) => (
              <Text key={k} style={styles.body}>
                <Text style={styles.strong}>{k}: </Text>
                {v}
              </Text>
            ))
          ) : (
            <Text style={styles.small}>No notes were written.</Text>
          )}
          {followUpLine(n) ? <Text style={styles.small}>{followUpLine(n)}</Text> : null}
          {visit.prescription ? <PrescriptionView prescription={visit.prescription} /> : <Text style={styles.small}>No prescription.</Text>}
          {visit.attachments.length ? (
            <View style={styles.list}>
              <Text style={styles.label}>Attached by the patient</Text>
              {visit.attachments.map((f) => (
                <ItemButton key={f.id} label={f.name} detail={fileDetail(f)} busy={opening === f.id} onPress={() => open('attachments', f.id)} />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The patient's whole DocNow record, when they shared it for this booking: lab reports, past
 * consultations (any doctor) and their medical files. Every look is logged on the server and the
 * patient sees when the doctor last opened it, so nothing loads until the doctor asks, and files are
 * fetched one at a time on tap, never as thumbnails.
 */
export function SharedRecordPanel({ consultationId }: { consultationId: string }) {
  const [record, setRecord] = useState<SharedRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('reports');
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  // Only the newest load may land: a slow first answer must not overwrite a refresh.
  const latest = useRef(0);
  // Set before the await, so a quick double tap opens (and logs) one view, not two.
  const openingNow = useRef(false);

  async function load() {
    const mine = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const r = await doctorApi.sharedRecord(consultationId);
      if (mine === latest.current) setRecord(r);
    } catch (e) {
      if (mine === latest.current) setError(friendlyError(e, 'The health record could not be loaded.'));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }

  async function open(kind: SharedItemKind, id: string) {
    if (openingNow.current) return;
    openingNow.current = true;
    setOpening(id);
    setOpenError(null);
    try {
      const link = await doctorApi.openSharedItem(consultationId, kind, id);
      await WebBrowser.openBrowserAsync(link.kind === 'report' ? reportsApi.publicUrl(link.viewToken) : link.url);
    } catch (e) {
      setOpenError(friendlyError(e, 'This file could not be opened. Please try again.'));
    } finally {
      openingNow.current = false;
      setOpening(null);
    }
  }

  const header = (
    <View style={styles.headerRow}>
      <Text style={styles.title} accessibilityRole="header">Health record</Text>
      {record || error ? (
        <Pressable onPress={() => void load()} disabled={loading} hitSlop={8} accessibilityRole="button" accessibilityLabel="Refresh health record">
          <Text style={styles.link}>{loading ? 'Loading...' : 'Refresh'}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (!record && !error) {
    return (
      <View style={styles.card} testID="shared-record">
        {header}
        <Text style={styles.body}>Lab reports, earlier consultations, files and vitals, if the patient shared them for this booking. The patient can see when you opened it.</Text>
        <ActionButton label="Open health record" busyLabel="Loading..." variant="soft" busy={loading} onPress={() => void load()} />
      </View>
    );
  }
  if (!record) {
    return (
      <View style={styles.card} testID="shared-record">
        {header}
        <Notice tone="error">{error ?? 'The health record could not be loaded.'}</Notice>
      </View>
    );
  }
  if (!record.shared) {
    return (
      <View style={styles.card} testID="shared-record">
        {header}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Notice tone="info">🔒 {closedMessage(record)}</Notice>
      </View>
    );
  }

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'reports', label: 'Lab reports', count: record.reports.length },
    { id: 'visits', label: 'Past visits', count: record.consultations.length },
    { id: 'files', label: 'Files', count: record.documents.length },
    // P8: older servers leave vitals out; null (a v1 consent) is explained below the tabs.
    ...(record.vitals
      ? [{ id: 'vitals' as const, label: 'Vitals', count: vitalsCount(record.vitals) }]
      : []),
  ];

  return (
    <View style={styles.card} testID="shared-record">
      {header}
      {/* A failed refresh keeps the last lists, so say they may be out of date. */}
      {error ? <Notice tone="error">{error} Showing what loaded earlier.</Notice> : null}
      <Text style={styles.small}>Shared by the patient until {formatIstDateTime(record.until)}. Each file you open is recorded.</Text>
      <View style={styles.tabs} accessibilityRole="tablist">
        {tabs.map((t) => {
          const on = tab === t.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              style={[styles.tab, tabs.length > 3 && styles.tabHalf, on && styles.tabOn]}
              accessibilityRole="tab"
              accessibilityLabel={`${t.label}, ${t.count}`}
              accessibilityState={{ selected: on }}
              aria-selected={on}>
              <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>{t.label} ({t.count})</Text>
            </Pressable>
          );
        })}
      </View>
      {record.vitals === null ? <Text style={styles.small}>Vitals are not included: the patient agreed to sharing before vitals were part of it.</Text> : null}
      {openError ? <Notice tone="error">{openError}</Notice> : null}
      <View style={styles.list}>
        {tab === 'reports'
          ? record.reports.length === 0
            ? <Text style={styles.small}>No DocNow lab reports yet.</Text>
            : record.reports.map((r) => (
                <ItemButton
                  key={r.id}
                  label={`${r.label}${r.isFullReport ? '' : ' (partial)'}`}
                  detail={formatIstDay(r.date)}
                  busy={opening === r.id}
                  onPress={() => void open('reports', r.id)}
                />
              ))
          : null}
        {tab === 'visits'
          ? record.consultations.length === 0
            ? <Text style={styles.small}>No earlier DocNow consultations.</Text>
            : record.consultations.map((v) => <PastVisit key={v.id} visit={v} opening={opening} open={(k, id) => void open(k, id)} />)
          : null}
        {tab === 'files'
          ? record.documents.length === 0
            ? <Text style={styles.small}>The patient has not uploaded any medical files.</Text>
            : record.documents.map((f) => (
                <ItemButton key={f.id} label={f.name} detail={fileDetail(f)} busy={opening === f.id} onPress={() => void open('documents', f.id)} />
              ))
          : null}
        {tab === 'vitals' ? <RecordVitalsSection vitals={record.vitals} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { ...Type.titleSm, color: Colors.ink },
  link: { ...Type.bodyStrong, color: Colors.primary },
  body: { ...Type.small, color: Colors.ink },
  strong: { fontFamily: Fonts.bold },
  small: { ...Type.caption, color: Colors.inkMuted },
  label: { ...Type.caption, color: Colors.inkMuted, textTransform: 'uppercase' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: Radius.md, backgroundColor: Colors.cardMuted },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.sm, paddingHorizontal: 4 },
  // Four tabs (with Vitals) sit two by two, like the web on a phone, so the labels are not cut.
  tabHalf: { flexBasis: '48%', flexGrow: 1 },
  tabOn: { backgroundColor: Colors.surface },
  tabText: { ...Type.caption, color: Colors.inkMuted },
  tabTextOn: { color: Colors.ink },
  list: { gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  itemIcon: { fontFamily: Fonts.regular, fontSize: 16 },
  itemName: { ...Type.bodyStrong, color: Colors.ink, flexShrink: 1, flexGrow: 1 },
  dim: { opacity: 0.6 },
  visit: { gap: 6, padding: 12, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  visitBody: { gap: 8, marginTop: 4 },
});
