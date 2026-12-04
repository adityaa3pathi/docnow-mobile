import { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { ConsultationRow } from '@/components/doctor/consultation-row';
import { TimeField } from '@/components/doctor/time-field';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { useDoctorConsultations } from '@/hooks/use-doctor-consultations';
import { friendlyError } from '@/lib/consult/api';
import { groupByIstDay } from '@/lib/consult/doctorConsultations';
import { badRange, isFiltered, PRESETS, presetRange, type HistoryFilters, type RangePreset } from '@/lib/consult/historyFilters';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

type Scope = 'upcoming' | 'past';

function List({ scope, filters }: { scope: Scope; filters: HistoryFilters }) {
  const upsideDown = badRange(filters);
  const q = useDoctorConsultations(scope, filters, !upsideDown);

  const pull = usePullRefresh(() => q.refetch());
  if (upsideDown) {
    return <View style={styles.pad}><Notice tone="error">The From date must be on or before the To date.</Notice></View>;
  }
  if (q.isLoading) return <LoadingBlock variant="screen" label="Loading consultations" />;
  if (q.error && q.items.length === 0) {
    return <View style={styles.pad}><ErrorState message={friendlyError(q.error)} onRetry={() => void q.refetch()} /></View>;
  }
  const refresh = <RefreshControl {...pull} tintColor={Colors.primary} />;
  if (q.items.length === 0) {
    return (
      <ScrollView contentContainerStyle={styles.pad} refreshControl={refresh}>
        {isFiltered(filters) ? (
          <EmptyState title="No consultations match" body="Try another name or dates." />
        ) : (
          <EmptyState
            title={scope === 'upcoming' ? 'No upcoming consultations' : 'No past consultations'}
            body={scope === 'upcoming' ? 'When a patient books you, it will show up here.' : 'Finished and cancelled consultations will show up here.'}
          />
        )}
      </ScrollView>
    );
  }
  const days = groupByIstDay(q.items, scope === 'past');
  // A new search keeps the last results up until its own arrive: dimmed, untappable, no Load more.
  const stale = q.isPlaceholderData;
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={refresh}>
      {stale ? (
        <View style={styles.searching} accessibilityLiveRegion="polite">
          <ActivityIndicator color={Colors.primary} />
          <Text style={styles.searchingText}>Searching...</Text>
        </View>
      ) : null}
      {days.map((day) => (
        <View key={day.key} style={[styles.group, stale && styles.stale]} pointerEvents={stale ? 'none' : 'auto'}>
          <Text style={styles.groupTitle} accessibilityRole="header">{day.label}</Text>
          {day.slots.map((item) => <ConsultationRow key={item.id} item={item} />)}
        </View>
      ))}
      {q.error ? <ErrorState message={friendlyError(q.error)} onRetry={() => void q.refetch()} /> : null}
      {q.hasNextPage && !stale ? (
        <ActionButton label="Load more" busyLabel="Loading..." variant="soft" busy={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} />
      ) : null}
    </ScrollView>
  );
}

/** Patient name (searched once typing pauses) and a range of days: quick ones, or From and To. */
function Filters({ scope, typed, onType, preset, onPreset, custom, onCustom }: {
  scope: Scope;
  typed: string;
  onType: (t: string) => void;
  preset: RangePreset;
  onPreset: (p: RangePreset) => void;
  custom: { from: string; to: string };
  onCustom: (c: { from: string; to: string }) => void;
}) {
  return (
    <View style={styles.filters}>
      <View style={styles.searchRow}>
        <TextInput
          style={styles.search}
          value={typed}
          onChangeText={onType}
          placeholder="Search by patient name"
          placeholderTextColor={Colors.mutedForeground}
          maxLength={80}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Search by patient name"
          testID="history-search"
        />
        {typed ? (
          <Pressable onPress={() => onType('')} style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear name search">
            <Text style={styles.clearText}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presets} accessibilityRole="radiogroup">
        {PRESETS[scope].map((p) => {
          const on = preset === p.value;
          return (
            <Pressable
              key={p.value}
              onPress={() => onPreset(p.value)}
              style={[styles.preset, on && styles.presetOn]}
              accessibilityRole="radio"
              accessibilityLabel={p.label}
              accessibilityState={{ checked: on }}
              aria-checked={on}>
              <Text style={[styles.presetText, on && styles.presetTextOn]}>{p.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {preset === 'custom' ? (
        <View style={styles.customRow}>
          <View style={styles.flex}><TimeField label="From" mode="date" value={custom.from} onChange={(from) => onCustom({ ...custom, from })} /></View>
          <View style={styles.flex}><TimeField label="To" mode="date" value={custom.to} onChange={(to) => onCustom({ ...custom, to })} /></View>
        </View>
      ) : null}
    </View>
  );
}

export default function DoctorConsultations() {
  const [scope, setScope] = useState<Scope>('upcoming');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState<RangePreset>('any');
  const [custom, setCustom] = useState({ from: '', to: '' });
  // Searches once typing pauses, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const range = preset === 'custom' ? custom : presetRange(preset);
  const filters: HistoryFilters = { q, ...range };
  const changeScope = (s: Scope) => {
    setScope(s);
    // Quick ranges point the other way in the other tab ("last 7" against "next 7").
    if (preset !== 'custom') setPreset('any');
  };
  return (
    <View style={styles.flex}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {(['upcoming', 'past'] as const).map((s) => {
          const active = scope === s;
          const label = s === 'upcoming' ? 'Upcoming' : 'Past';
          return (
            <Pressable
              key={s}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => changeScope(s)}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}>
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Filters scope={scope} typed={typed} onType={setTyped} preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} />
      <List key={scope} scope={scope} filters={filters} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  pad: { padding: 16 },
  content: { padding: 16, gap: 12 },
  tabs: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 0 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.muted },
  tabActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  tabText: { fontFamily: Fonts.bold, color: Colors.foreground },
  tabTextActive: { color: Colors.primaryForeground },
  group: { gap: 8 },
  groupTitle: { fontSize: 12, fontFamily: Fonts.bold, textTransform: 'uppercase', color: Colors.mutedForeground },
  filters: { gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  searchRow: { flexDirection: 'row', alignItems: 'center' },
  search: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 12, paddingRight: 40, fontFamily: Fonts.regular, fontSize: 15, color: Colors.foreground, backgroundColor: Colors.card },
  clear: { position: 'absolute', right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontFamily: Fonts.regular, fontSize: 16, color: Colors.mutedForeground },
  presets: { gap: 8 },
  preset: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card },
  presetOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  presetText: { fontSize: 13, fontFamily: Fonts.semibold, color: Colors.foreground },
  presetTextOn: { color: Colors.primaryForeground },
  customRow: { flexDirection: 'row', gap: 12 },
  searching: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchingText: { fontFamily: Fonts.regular, fontSize: 13, color: Colors.mutedForeground },
  stale: { opacity: 0.4 },
});
