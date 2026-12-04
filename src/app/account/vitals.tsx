import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { Notice } from '@/components/doctor/ui';
import { Chips } from '@/components/vitals/chips';
import { PeriodsPanel } from '@/components/vitals/periods-panel';
import { ReadingsPanel } from '@/components/vitals/readings-panel';
import { Colors, Radius, Type } from '@/constants/theme';
import { friendlyError, people } from '@/lib/consult/api';
import { RECORD_ACCESS_DAYS } from '@/lib/consult/consent';
import { sortPeople } from '@/lib/consult/people';
import { isSelfPerson } from '@/lib/health';
import { tracksPeriods, type VitalKind } from '@/lib/vitals';
import { gated } from '@/components/feature-gate';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';

type Shown = VitalKind | 'PERIODS';
const PEOPLE_KEY = ['account', 'vitals-people'] as const;

/**
 * Vitals tracker for the account holder and each family member (web: Profile › Vitals): blood
 * pressure and sugar readings with a trend, and period logs with a calendar and a labelled estimate.
 * The server refuses impossible values and says why; DocNow never judges a value or gives advice.
 */
function VitalsScreen() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: PEOPLE_KEY,
    // A thin profile can not make a Self person, and that is fine to skip.
    queryFn: async () => sortPeople(await people.ensureSelf().catch(() => undefined).then(() => people.list())),
  });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [view, setView] = useState<Shown>('BP');
  const [refreshing, setRefreshing] = useState(false);

  if (list.isLoading) return <LoadingBlock variant="screen" label="Loading vitals" />;
  if (!list.data) {
    return (
      <View style={styles.pad}>
        <ErrorState message={list.error ? friendlyError(list.error) : 'We could not load your vitals.'} onRetry={() => void list.refetch()} />
      </View>
    );
  }
  const person = list.data.find((p) => p.id === chosenId) ?? list.data[0] ?? null;
  if (!person) {
    return (
      <View style={styles.pad}>
        <Notice tone="info">Complete your profile first, then add your vitals here.</Notice>
      </View>
    );
  }

  const views: [Shown, string][] = [['BP', 'Blood pressure'], ['SUGAR', 'Blood sugar'], ...(tracksPeriods(person.gender) ? [['PERIODS', 'Periods'] as [Shown, string]] : [])];
  const shown = views.some(([v]) => v === view) ? view : 'BP';
  const forName = isSelfPerson(person) ? 'you' : person.name;

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['vitals'] }), queryClient.invalidateQueries({ queryKey: PEOPLE_KEY })]).finally(() =>
      setRefreshing(false),
    );
  }

  return (
    <KeyboardScreen style={styles.flex}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={Colors.primary} />}>
        <Text style={styles.intro}>
          Keep blood pressure, blood sugar and periods in one place. A doctor sees them only when you tick “Share health record” for a consultation, and
          only until {RECORD_ACCESS_DAYS} days after it.
        </Text>

        {list.data.length > 1 ? (
          <Chips
            label="Whose vitals"
            options={list.data.map((p) => [p.id, isSelfPerson(p) ? `${p.name} (you)` : `${p.name} · ${p.relation}`] as [string, string])}
            value={person.id}
            onChange={(id) => {
              setChosenId(id);
              // A tab the next person does not have falls back to BP for good, not just while shown.
              if (view === 'PERIODS' && !tracksPeriods(list.data?.find((p) => p.id === id)?.gender)) setView('BP');
            }}
          />
        ) : null}

        <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="Kind of vitals">
          {views.map(([v, label]) => {
            const on = shown === v;
            return (
              <Pressable
                key={v}
                onPress={() => setView(v)}
                style={[styles.tab, on && styles.tabOn]}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected: on }}
                aria-selected={on}>
                <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Keyed by person (and kind), so forms and ranges start fresh after a switch. */}
        {shown === 'PERIODS' ? (
          <PeriodsPanel key={person.id} personId={person.id} forName={forName} />
        ) : (
          <ReadingsPanel key={`${person.id}-${shown}`} kind={shown} personId={person.id} forName={forName} />
        )}
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  pad: { flex: 1, padding: 16, backgroundColor: Colors.background },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  intro: { ...Type.small, color: Colors.inkMuted },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: Radius.md, backgroundColor: Colors.surfaceMuted },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.sm, paddingHorizontal: 4 },
  tabOn: { backgroundColor: Colors.surface },
  tabText: { ...Type.caption, color: Colors.inkMuted },
  tabTextOn: { color: Colors.primary },
});

// Dark launch: off for this person, the screen is not mounted and a link lands on Not available.
export default gated('consult', VitalsScreen);
