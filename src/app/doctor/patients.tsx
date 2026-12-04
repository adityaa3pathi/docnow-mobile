import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { ActionButton } from '@/components/doctor/ui';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { doctor, friendlyError } from '@/lib/consult/api';
import { mergePages } from '@/lib/consult/doctorConsultations';
import { visitLine } from '@/lib/consult/records';
import { serverNow } from '@/lib/consult/time';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

/** People this doctor has seen or is booked to see, newest visit first, with a name search. */
export default function DoctorPatientsScreen() {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);

  // The search is part of the key, so a "Show more" page always belongs to the list on screen.
  const list = useInfiniteQuery({
    queryKey: ['doctor', 'patients', q],
    queryFn: ({ pageParam }) => doctor.patients(q, pageParam),
    placeholderData: keepPreviousData,
    initialPageParam: 1,
    getNextPageParam: (last) => last.nextPage ?? undefined,
    staleTime: 0,
  });
  const items = mergePages(list.data?.pages ?? []);
  const pull = usePullRefresh(() => list.refetch());
  const stale = list.isPlaceholderData;
  const now = serverNow();

  return (
    <View style={styles.flex}>
      <View style={styles.top}>
        <Text style={styles.intro}>People you have seen or are booked to see. Their full health record opens from a booking they shared it for.</Text>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.search}
            value={typed}
            onChangeText={setTyped}
            placeholder="Search by name"
            placeholderTextColor={Colors.mutedForeground}
            maxLength={80}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search patients by name"
            testID="patient-search"
          />
          {typed ? (
            <Pressable onPress={() => setTyped('')} style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear search">
              <Text style={styles.clearText}>✕</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {list.isLoading ? (
        <LoadingBlock label="Loading patients" />
      ) : list.error && items.length === 0 ? (
        <View style={styles.pad}><ErrorState message={friendlyError(list.error)} onRetry={() => void list.refetch()} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
          {stale ? (
            <View style={styles.searching} accessibilityLiveRegion="polite">
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.small}>Searching...</Text>
            </View>
          ) : null}
          {items.length === 0 ? (
            <EmptyState title={q ? 'No patients with that name' : 'No patients yet'} body={q ? 'Try part of the name.' : 'People appear here once they book you.'} />
          ) : (
            <View style={[styles.list, stale && styles.dim]} pointerEvents={stale ? 'none' : 'auto'}>
              {items.map((p) => (
                <Pressable
                  key={p.id}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => router.push({ pathname: '/doctor/patients/[id]', params: { id: p.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.name}, ${p.age} years, ${p.gender}. ${visitLine(p, now)}`}>
                  <View style={styles.flexItem}>
                    <Text style={styles.name} numberOfLines={1}>{p.name}</Text>
                    <Text style={styles.small}>{p.age} years · {p.gender}</Text>
                    <Text style={styles.small}>{visitLine(p, now)}</Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </View>
          )}
          {list.error && items.length ? <ErrorState message={friendlyError(list.error)} onRetry={() => void list.refetch()} /> : null}
          {list.hasNextPage && !stale ? (
            <ActionButton label="Show more" busyLabel="Loading..." variant="soft" busy={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  flexItem: { flex: 1, minWidth: 0, gap: 2 },
  pad: { padding: 16 },
  top: { gap: 10, paddingHorizontal: 16, paddingTop: 16 },
  intro: { ...Type.small, color: Colors.inkMuted },
  searchRow: { flexDirection: 'row', alignItems: 'center' },
  search: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 12, paddingRight: 40, fontFamily: Fonts.regular, fontSize: 15, color: Colors.foreground, backgroundColor: Colors.card },
  clear: { position: 'absolute', right: 4, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontFamily: Fonts.regular, fontSize: 16, color: Colors.mutedForeground },
  content: { padding: 16, gap: 10 },
  searching: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { gap: 8 },
  dim: { opacity: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.muted, backgroundColor: Colors.background },
  pressed: { opacity: 0.7 },
  name: { fontFamily: Fonts.bold, fontSize: 16, color: Colors.foreground },
  small: { ...Type.caption, color: Colors.inkMuted },
  chevron: { fontFamily: Fonts.regular, fontSize: 22, color: Colors.mutedForeground },
});
