import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { CalendarClock, ChevronRight, Zap } from 'lucide-react-native';
import React, { useCallback, useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DoctorCard } from '@/components/consult/doctor-card';
import { DoctorFilters } from '@/components/consult/doctor-filters';
import { InstantCard } from '@/components/consult/instant-card';
import { SpecialtyChips } from '@/components/consult/specialty-chips';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { Colors, FontScale, Radius, Type } from '@/constants/theme';
import { consult, friendlyError } from '@/lib/consult/api';
import {
  activeFilterCount, directoryQuery, FILTER_PARAM_KEYS, filtersFromParams, filtersToParams, mergeDoctorPages, nextDirectoryPage, NO_FILTERS,
  type DoctorFilterState,
} from '@/lib/consult/doctorFilters';

/**
 * Consult tab: verified doctors, filtered, sorted and paged by the server. The specialty and every
 * filter live in the route params, so they survive going back and can come from a deep link. More
 * doctors load as the list is scrolled.
 */
export default function DoctorsScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<Record<string, string>>();
  const specialtyId = params.specialty || null;
  // Only the filter keys decide the state, so an unrelated param change keeps the same object.
  const filterKey = FILTER_PARAM_KEYS.map((k) => params[k] ?? '').join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filters = useMemo(() => filtersFromParams(params), [filterKey]);
  const setFilters = useCallback((next: DoctorFilterState) => router.setParams(filtersToParams(next)), []);
  const setSpecialty = (id: string | null) => router.setParams({ specialty: id ?? '' });

  const specialties = useQuery({ queryKey: ['consult', 'specialties'], queryFn: consult.specialties });
  const query = directoryQuery(filters, specialtyId);
  const doctors = useInfiniteQuery({
    // The whole query but the page is the key, so a later page always belongs to the list on screen.
    queryKey: ['consult', 'directory', query],
    queryFn: ({ pageParam }) => consult.directory({ ...query, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: nextDirectoryPage,
    // A filter change keeps the old list (dimmed) on screen until the new one arrives.
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const first = doctors.data?.pages[0];
  const items = mergeDoctorPages(doctors.data?.pages ?? []);
  const stale = doctors.isPlaceholderData;
  const loading = doctors.isLoading;
  const failed = !!doctors.error && !first;
  const filtered = activeFilterCount(filters) > 0 || filters.q.trim() !== '';
  const loadMore = () => {
    if (doctors.hasNextPage && !doctors.isFetchingNextPage && !doctors.isFetchNextPageError && !stale) void doctors.fetchNextPage();
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <Text style={styles.title} accessibilityRole="header">Consult a Doctor</Text>
          <Text style={styles.subtitle}>Video consultations with verified doctors</Text>
        </View>
        <Pressable
          style={styles.myBtn}
          onPress={() => router.push('/consult/my')}
          accessibilityRole="button"
          accessibilityLabel="My consultations">
          <CalendarClock size={18} color={Colors.primary} />
          <Text style={styles.myText}>My Consults</Text>
          <ChevronRight size={16} color={Colors.primary} />
        </Pressable>
      </View>
      <InstantCard />
      {specialties.data && specialties.data.length > 0 ? (
        <SpecialtyChips specialties={specialties.data} value={specialtyId} onChange={setSpecialty} />
      ) : null}
      <DoctorFilters
        value={filters}
        onChange={setFilters}
        languages={first?.languages ?? []}
        total={stale || !first ? null : first.total}
        loading={loading || stale}
      />
      {/* Online now: these Docs take instant calls, which go to the first free one, not a chosen one. */}
      {filters.now && !stale && items.length > 0 ? (
        <View style={styles.banner} testID="online-now-banner">
          <Text style={styles.bannerTitle}>Want to talk now?</Text>
          <Text style={styles.bannerBody}>
            Consult a Doc now connects you to the first free Doc who is online. You pay only after a Doc accepts. To pick a doctor, book a time on their card.
          </Text>
          <Pressable style={styles.bannerBtn} onPress={() => router.push('/consult/now')} accessibilityRole="button" accessibilityLabel="Consult a Doc now">
            <Zap size={16} color={Colors.onPrimary} />
            <Text style={styles.bannerBtnText}>Consult a Doc now</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  const empty = (() => {
    if (loading) return <LoadingBlock label="Loading verified doctors..." />;
    if (failed) return <ErrorState message={friendlyError(doctors.error)} onRetry={() => void doctors.refetch()} />;
    if (!first || first.total > 0) return null;
    if (!filtered) {
      return (
        <EmptyState
          title="No doctors found"
          body={specialtyId ? 'No doctors are available for this specialty right now.' : 'No doctors are currently available. Please check back soon.'}
          action={specialtyId ? <TextButton label="Show all doctors" onPress={() => setSpecialty(null)} /> : undefined}
        />
      );
    }
    if (filters.now && specialtyId && specialtyId !== first.onlineSpecialtyId) {
      return (
        <EmptyState
          title="Online now is for General Physicians"
          body="Only General Physicians take calls straight away. Book a time with this specialty, or see who is online across all doctors."
          action={<TextButton label="Show all specialties" onPress={() => setSpecialty(null)} />}
        />
      );
    }
    if (filters.now) {
      return (
        <EmptyState
          title="No Doc is online right now"
          body="Book a time with any doctor instead, or check again in a few minutes."
          action={<TextButton label="Show all doctors" onPress={() => setFilters({ ...filters, now: false })} />}
        />
      );
    }
    return (
      <EmptyState
        title="No doctors match"
        body={filters.q.trim() ? `No doctor's name matches "${filters.q.trim()}". Check the spelling, or remove a filter.` : 'Try removing a filter to see more doctors.'}
        action={<TextButton label="Clear filters" onPress={() => setFilters(NO_FILTERS)} />}
      />
    );
  })();

  const footer = doctors.isFetchingNextPage ? (
    <View style={styles.more} accessibilityLiveRegion="polite">
      <ActivityIndicator color={Colors.primary} />
      <Text style={styles.moreText}>Loading more doctors...</Text>
    </View>
  ) : doctors.isFetchNextPageError ? (
    <View style={styles.cardWrap}>
      <ErrorState message={friendlyError(doctors.error)} onRetry={() => void doctors.fetchNextPage()} />
    </View>
  ) : undefined;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={loading || failed ? [] : items}
        keyExtractor={(d) => d.id}
        renderItem={({ item }) => (
          <View style={[styles.cardWrap, stale && styles.dim]} pointerEvents={stale ? 'none' : 'auto'}>
            <DoctorCard doctor={item} />
          </View>
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ? <View style={styles.cardWrap}>{empty}</View> : undefined}
        ListFooterComponent={footer}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={doctors.isRefetching && !doctors.isFetchingNextPage && !stale}
            onRefresh={() => {
              void specialties.refetch();
              void doctors.refetch();
            }}
            tintColor={Colors.primary}
          />
        }
      />
    </View>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.textBtn}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { paddingBottom: 32 },
  flex: { flex: 1 },
  header: { paddingTop: 12, paddingBottom: 8, gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  title: { fontSize: FontScale.hero, fontWeight: '800', color: Colors.foreground },
  subtitle: { fontSize: FontScale.body - 1, color: Colors.mutedForeground, marginTop: 2 },
  myBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 10, borderRadius: Radius.lg, backgroundColor: Colors.primaryTint },
  myText: { fontSize: FontScale.caption, fontWeight: '800', color: Colors.primary },
  cardWrap: { paddingHorizontal: 16, paddingBottom: 12 },
  link: { color: Colors.primary, fontWeight: '700', fontSize: FontScale.body },
  textBtn: { justifyContent: 'center', minHeight: 44 },
  dim: { opacity: 0.5 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16 },
  moreText: { ...Type.small, color: Colors.inkMuted },
  banner: { gap: 8, marginHorizontal: 16, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.success, backgroundColor: Colors.successSoft },
  bannerTitle: { ...Type.bodyStrong, color: Colors.successInk },
  bannerBody: { ...Type.small, color: Colors.ink },
  bannerBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: Radius.md, backgroundColor: Colors.primary },
  bannerBtnText: { ...Type.bodyStrong, color: Colors.onPrimary },
});
