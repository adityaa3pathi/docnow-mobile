import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { offers } from '@/lib/checkout/api';
import { liveOffers, offerLines } from '@/lib/checkout/offer-text';
import { friendlyError } from '@/lib/consult/api';
import { gated } from '@/components/feature-gate';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

/**
 * Offers (P14): where an offers push with the `docnow://offers` link lands. Lists the lab-test
 * promo codes on sale now; a code is applied at checkout, so this page only shows it.
 */
function OffersScreen() {
    const promos = useQuery({ queryKey: ['checkout', 'promos'], queryFn: offers.available, staleTime: 60_000 });

    const pull = usePullRefresh(() => promos.refetch());
    if (promos.isLoading) return <LoadingBlock variant="screen" label="Loading offers" />;
    if (promos.error) {
        return (
            <View style={styles.pad}>
                <ErrorState message={friendlyError(promos.error)} onRetry={() => void promos.refetch()} />
            </View>
        );
    }

    const list = liveOffers(promos.data ?? []);

    return (
        <ScrollView
            contentContainerStyle={styles.pad}
            refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
            {list.length === 0 ? (
                <EmptyState title="No offers right now" body="New offers show up here. Lab test prices are already discounted on the app." />
            ) : (
                list.map((promo) => {
                    const { off, details } = offerLines(promo);
                    return (
                        <View key={promo.id} style={styles.card} testID={`offer-${promo.code}`}>
                            <Text style={styles.off}>{off}</Text>
                            {promo.description ? <Text style={styles.body}>{promo.description}</Text> : null}
                            {details.map((d) => (
                                <Text key={d} style={styles.small}>{d}</Text>
                            ))}
                            <View style={styles.codeRow}>
                                <Text style={styles.small}>Code</Text>
                                <Text style={styles.code} selectable accessibilityLabel={`Code ${promo.code}`}>{promo.code}</Text>
                            </View>
                        </View>
                    );
                })
            )}
            <Text style={styles.small}>Codes apply to lab tests and packages. Pick one at checkout, under View coupons.</Text>
            <Pressable style={styles.cta} onPress={() => router.push({ pathname: '/tests/explore', params: { segment: 'tests' } })} accessibilityRole="button" accessibilityLabel="Browse lab tests">
                <Text style={styles.ctaText}>Browse lab tests</Text>
            </Pressable>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    pad: { padding: Space[4], gap: Space[3] },
    card: { gap: Space[1], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    off: { ...Type.bodyStrong, color: Colors.primary, fontSize: 17 },
    body: { ...Type.body, color: Colors.ink },
    small: { ...Type.small, color: Colors.inkMuted },
    codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Space[2], paddingTop: Space[2], borderTopWidth: 1, borderTopColor: Colors.border, borderStyle: 'dashed' },
    code: { fontFamily: Fonts.semibold, fontSize: 15, letterSpacing: 1, color: Colors.ink },
    cta: { backgroundColor: Colors.primary, borderRadius: Radius.md, paddingVertical: 12, alignItems: 'center' },
    ctaText: { color: Colors.primaryForeground, fontFamily: Fonts.bold },
});

// Dark launch: off for this person, the screen is not mounted and a link lands on Not available.
export default gated('push_campaigns', OffersScreen);
