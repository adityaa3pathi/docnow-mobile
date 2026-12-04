import { router, useLocalSearchParams } from 'expo-router';
import { BadgeCheck, Check, ChevronLeft, ChevronRight, Clock, Droplet, FlaskConical, House, Info, ShoppingCart } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState, ErrorRetryState } from '@/components/tests/empty-state';
import { TestDetailSkeleton } from '@/components/tests/test-card-skeleton';
import { PhlebotomistGuaranteeCard } from '@/components/tests/trust-badges';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { formatRupees } from '@/lib/consult/format';
import { hapticNotify, NotificationFeedbackType } from '@/lib/haptics';
import { catalogApi } from '@/lib/tests/api';
import { countForCode, useAddByCode, useCart } from '@/lib/cart';
import type { CatalogItem } from '@/lib/tests/types';
import { safeBack } from '@/lib/navigation';

export default function TestDetailScreen() {
  const insets = useSafeAreaInsets();
  const { code } = useLocalSearchParams<{ code: string }>();
  const { cart, count: cartCount } = useCart();
  const addToCart = useAddByCode();
  const getItemCount = (testCode: string) => countForCode(cart, testCode);

  const [item, setItem] = useState<CatalogItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [adding, setAdding] = useState(false);
  const [addFailed, setAddFailed] = useState(false);
  // The scroll content ends above the sticky bar, measured, so the last section is never under it.
  const [barHeight, setBarHeight] = useState(88);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;

    async function loadData() {
      try {
        setLoading(true);
        setLoadFailed(false);
        const prod = await catalogApi.detail(code as string);
        if (!cancelled) {
          setItem(prod);
        }
      } catch (err: any) {
        // A 404 falls through to "Test not found"; anything else is retryable
        if (!cancelled && err?.response?.status !== 404) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadData();
    return () => {
      cancelled = true;
    };
  }, [code, reloadKey]);

  const handleAddToCart = async () => {
    if (!item) return;
    setAddFailed(false);
    try {
      setAdding(true);
      const added = await addToCart(item.partnerCode);
      hapticNotify(added ? NotificationFeedbackType.Success : NotificationFeedbackType.Error);
      if (!added) setAddFailed(true);
    } catch {
      hapticNotify(NotificationFeedbackType.Error);
      setAddFailed(true);
    } finally {
      setAdding(false);
    }
  };

  if (loading) {
    return <TestDetailSkeleton />;
  }

  if (!item) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        {loadFailed ? (
          <ErrorRetryState
            title="Couldn’t load test details"
            onRetry={() => setReloadKey((k) => k + 1)}
          />
        ) : (
          <EmptyState
            icon={FlaskConical}
            title="Test not found"
            subtitle="This test may have been discontinued or is unavailable right now."
            actionLabel="Browse All Tests"
            onAction={() => router.replace({ pathname: '/tests/explore', params: { segment: 'tests' } })}
            secondaryLabel="Go Back"
            onSecondaryAction={() => safeBack()}
          />
        )}
      </View>
    );
  }

  const price = item.discountedPrice ?? item.displayPrice;
  const hasDiscount = item.discountedPrice !== null && item.discountedPrice < item.displayPrice;
  const count = getItemCount(item.partnerCode);
  const fastingAdvice = item.detailsData?.fastingAdvice?.trim();
  const discountPercent = hasDiscount
    ? Math.round(((item.displayPrice - item.discountedPrice!) / item.displayPrice) * 100)
    : 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => safeBack()} style={styles.backBtn}>
          <ChevronLeft size={26} color={Colors.foreground} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {item.name}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/shop/cart')}
          style={styles.cartIconBox}
          accessibilityLabel={cartCount > 0 ? `Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'Cart'}>
          <ShoppingCart size={22} color={Colors.foreground} />
          {cartCount > 0 && (
            <View style={styles.cartBadge}>
              <Text style={styles.cartBadgeText}>{cartCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: barHeight + 16 }]}>
        {/* Badges */}
        <View style={styles.badgeRow}>
          <View style={styles.typeBadge}>
            <Text style={styles.typeBadgeText}>{item.type}</Text>
          </View>
          <View style={styles.certBadge}>
            <BadgeCheck size={12} color={Colors.success} />
            <Text style={styles.certBadgeText}>NABL & CAP Certified Partner</Text>
          </View>
        </View>

        {/* Title & Description */}
        <Text style={styles.title}>{item.name}</Text>
        {item.description ? <Text style={styles.desc}>{item.description}</Text> : null}

        {/* Price Card */}
        <View style={styles.priceCard}>
          <View>
            <View style={styles.priceRow}>
              <Text style={styles.price}>{formatRupees(price)}</Text>
              {hasDiscount && <Text style={styles.mrp}>{formatRupees(item.displayPrice)}</Text>}
            </View>
            {hasDiscount && (
              <Text style={styles.discountBadge}>Save {discountPercent}% on this test</Text>
            )}
          </View>
          <View style={styles.guaranteeBox}>
            <Text style={styles.guaranteeText}>100% Free Home Sample Collection on orders above ₹500</Text>
          </View>
        </View>

        {/* Clinical Info Cards */}
        <View style={styles.infoGrid}>
          {item.sampleType && (
            <View style={styles.infoCard}>
              <Droplet size={20} color={Colors.primary} />
              <Text style={styles.infoLabel}>Sample Type</Text>
              <Text style={styles.infoVal}>{item.sampleType}</Text>
            </View>
          )}

          {item.reportTime && (
            <View style={styles.infoCard}>
              <Clock size={20} color={Colors.primary} />
              <Text style={styles.infoLabel}>Report Delivery</Text>
              <Text style={styles.infoVal}>{item.reportTime}</Text>
            </View>
          )}

          <View style={styles.infoCard}>
            <House size={20} color={Colors.primary} />
            <Text style={styles.infoLabel}>Collection Mode</Text>
            <Text style={styles.infoVal}>At Home</Text>
          </View>
        </View>

        <PhlebotomistGuaranteeCard style={styles.guaranteeCard} />

        {/* Fasting advice comes from the lab, per test; a test with none (urine, most hormone tests) shows no card. */}
        {fastingAdvice ? (
          <View style={styles.advisoryCard}>
            <Info size={18} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.advisoryTitle}>Fasting</Text>
              <Text style={styles.advisoryText}>{fastingAdvice}</Text>
            </View>
          </View>
        ) : null}

        {/* Parameters Included */}
        {item.parameters && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Parameters Included</Text>
            <View style={styles.paramBox}>
              <Text style={styles.paramText}>{item.parameters}</Text>
            </View>
          </View>
        )}

        {/* Partner Trust Assurance */}
        <View style={styles.trustSection}>
          <Text style={styles.trustTitle}>DocNow Diagnostic Promise</Text>
          <View style={styles.trustRow}>
            <Check size={14} color={Colors.success} />
            <Text style={styles.trustPoint}>Digital reports accessible anytime in your health records</Text>
          </View>
        </View>
      </ScrollView>

      {/* Sticky Bottom Checkout Action */}
      <View
        style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}
        onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}>
        {addFailed && !adding ? (
          <Text style={styles.addError} accessibilityLiveRegion="polite" testID="add-to-cart-error">
            Couldn’t add this test. Check your connection and try again.
          </Text>
        ) : null}
        <View>
          <Text style={styles.bottomPriceLabel}>Total Price</Text>
          <Text style={styles.bottomPrice}>{formatRupees(price)}</Text>
        </View>

        {count > 0 ? (
          <View style={styles.actionButtonGroup}>
            <Pressable
              accessibilityRole="button"
              style={[styles.addFamilyBtn, adding && { opacity: 0.7 }]}
              disabled={adding}
              accessibilityLabel={`Add ${item.name} for a family member`}
              accessibilityState={{ busy: adding, disabled: adding }}
              onPress={handleAddToCart}>
              {adding ? (
                <ActivityIndicator color={Colors.primary} size="small" />
              ) : (
                <Text style={styles.addFamilyBtnText}>+ For Family</Text>
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              style={styles.goToCartBtn}
              onPress={() => router.push('/shop/cart')}>
              <Text style={styles.goToCartBtnText}>Go to Cart{count > 1 ? ` (${count})` : ''}</Text>
              <ChevronRight size={16} color={Colors.onPrimary} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            style={[styles.actionBtn, adding && { opacity: 0.7 }]}
            disabled={adding}
            onPress={handleAddToCart}>
            {adding ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.actionBtnText}>Add to Cart</Text>
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  backBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    flex: 1,
    textAlign: 'center',
  },
  scroll: {
    padding: 16,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  typeBadge: {
    backgroundColor: Colors.primarySubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.xs,
  },
  typeBadgeText: {
    fontSize: 11,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  certBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.tealTint,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.xs,
  },
  certBadgeText: {
    fontSize: 11,
    fontFamily: Fonts.bold,
    color: Colors.teal,
  },
  title: {
    fontSize: 22,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    lineHeight: 28,
  },
  desc: {
    fontFamily: Fonts.regular, fontSize: 14,
    color: Colors.mutedForeground,
    marginTop: 8,
    lineHeight: 20,
  },
  priceCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    padding: 16,
    marginTop: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  price: {
    fontSize: 24,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  mrp: {
    fontFamily: Fonts.regular, fontSize: 16,
    color: Colors.mutedForeground,
    textDecorationLine: 'line-through',
  },
  discountBadge: {
    fontSize: 12,
    fontFamily: Fonts.bold,
    color: Colors.success,
    marginTop: 4,
  },
  guaranteeBox: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  guaranteeText: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.mutedForeground,
  },
  infoGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  infoCard: {
    flex: 1,
    gap: 4,
    backgroundColor: Colors.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    alignItems: 'center',
  },
  infoLabel: {
    fontFamily: Fonts.regular, fontSize: 11,
    color: Colors.mutedForeground,
  },
  infoVal: {
    fontSize: 13,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginTop: 2,
    textAlign: 'center',
  },
  advisoryCard: {
    flexDirection: 'row',
    backgroundColor: Colors.amberTint,
    borderColor: Colors.warning,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: 14,
    marginTop: 16,
    gap: 10,
  },
  advisoryTitle: {
    fontSize: 13,
    fontFamily: Fonts.bold,
    color: Colors.warning,
  },
  advisoryText: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.foreground,
    marginTop: 2,
    lineHeight: 17,
  },
  section: {
    marginTop: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginBottom: 10,
  },
  paramBox: {
    backgroundColor: Colors.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
  },
  paramText: {
    fontFamily: Fonts.regular, fontSize: 14,
    color: Colors.foreground,
    lineHeight: 20,
  },
  trustSection: {
    marginTop: 20,
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.primarySubtle,
  },
  trustTitle: {
    fontSize: 14,
    fontFamily: Fonts.bold,
    color: Colors.primary,
    marginBottom: 8,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  trustPoint: {
    flex: 1,
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.foreground,
    lineHeight: 20,
    marginBottom: 4,
  },
  addError: {
    width: '100%',
    marginBottom: 8,
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.destructive,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.card,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: 20,
    paddingTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 8,
  },
  bottomPriceLabel: {
    fontFamily: Fonts.regular, fontSize: 11,
    color: Colors.mutedForeground,
  },
  bottomPrice: {
    fontSize: 20,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  actionBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 28,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 140,
  },
  actionBtnText: {
    color: '#fff',
    fontSize: 15,
    fontFamily: Fonts.bold,
  },
  cartIconBox: {
    position: 'relative',
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: Colors.primary,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  cartBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontFamily: Fonts.bold,
  },
  actionButtonGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addFamilyBtn: {
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFamilyBtnText: {
    color: Colors.primary,
    fontSize: 13,
    fontFamily: Fonts.bold,
  },
  goToCartBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    paddingVertical: 11,
    minHeight: 44,
    flexDirection: 'row',
    gap: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goToCartBtnText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
  center: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  guaranteeCard: {
    marginTop: 16,
  },
});
