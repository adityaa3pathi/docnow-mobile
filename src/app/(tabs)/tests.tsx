import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, House, ShoppingCart, X } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState } from '@/components/tests/empty-state';
import { PatientSheet } from '@/components/tests/patient-sheet';
import { CartItemSkeleton } from '@/components/tests/test-card-skeleton';
import { AccreditationBanner } from '@/components/tests/trust-badges';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { formatRupees } from '@/lib/consult/format';
import { hapticImpact, ImpactFeedbackStyle } from '@/lib/haptics';
import {
  calculateCollectionFee,
  SAMPLE_COLLECTION_FEE,
  SAMPLE_COLLECTION_FEE_THRESHOLD,
} from '@/lib/tests/api';
import { useCart } from '@/lib/tests/cart-context';
import { useConsultOn } from '@/lib/features';
import type { CartItem, Patient } from '@/lib/tests/types';
import Animated from 'react-native-reanimated';
import { Motion } from '@/constants/motion';
import { pushOnce } from '@/lib/navigation';

export default function TestsCartScreen() {
  const insets = useSafeAreaInsets();
  const consultOn = useConsultOn();
  const {
    cart,
    items,
    loading,
    refreshCart,
    removeFromCart,
    assignPatient,
    clearCart,
  } = useCart();
  const [removingId, setRemovingId] = useState<string | null>(null);
  // The list ends above the sticky checkout bar, measured: a fixed 140 px fell short on notched phones.
  const [barHeight, setBarHeight] = useState(150);

  // Patient sheet state
  const [assigningItem, setAssigningItem] = useState<CartItem | null>(null);
  const [showPatientSheet, setShowPatientSheet] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refreshCart();
    }, [refreshCart]),
  );

  const handleRemove = async (itemId: string) => {
    hapticImpact(ImpactFeedbackStyle.Light);
    try {
      setRemovingId(itemId);
      const success = await removeFromCart(itemId);
      if (!success) {
        Alert.alert('Error', 'Unable to remove test from cart');
      }
    } catch {
      Alert.alert('Error', 'Unable to remove test from cart');
    } finally {
      setRemovingId(null);
    }
  };

  const handleClearCart = () => {
    Alert.alert('Clear Cart', 'Remove all tests from your cart?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear All',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearCart();
          } catch {
            Alert.alert('Error', 'Unable to clear cart');
          }
        },
      },
    ]);
  };

  const handlePatientSelect = async (patient: Patient) => {
    if (!assigningItem) return;
    try {
      const success = await assignPatient(assigningItem.id, patient.id);
      if (!success) {
        Alert.alert('Error', 'Failed to assign family member to this test');
      }
    } catch {
      Alert.alert('Error', 'Failed to assign family member to this test');
    } finally {
      setAssigningItem(null);
    }
  };

  const subtotal = items.reduce((sum, item) => sum + (item.price || 0), 0);
  const collectionFee = calculateCollectionFee(subtotal);
  const total = subtotal + collectionFee;
  const shortfall = SAMPLE_COLLECTION_FEE_THRESHOLD - subtotal;

  const renderItem = ({ item }: { item: CartItem }) => {
    const isRemoving = removingId === item.id;
    return (
      <Animated.View style={styles.card} entering={Motion.rowIn} exiting={Motion.rowOut}>
        <View style={styles.cardTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemName} numberOfLines={2}>
              {item.testName}
            </Text>
            <Text style={styles.itemPrice}>{formatRupees(item.price)}</Text>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => handleRemove(item.id)}
            disabled={isRemoving}
            style={styles.removeBtn}
            accessibilityLabel={`Remove ${item.testName}`}
            accessibilityState={{ busy: isRemoving, disabled: isRemoving }}>
            {isRemoving ? (
              <ActivityIndicator size="small" color={Colors.destructive} />
            ) : (
              <X size={18} color={Colors.mutedForeground} />
            )}
          </Pressable>
        </View>

        {/* Patient Assignment Selector */}
        <Pressable
          accessibilityRole="button"
          style={styles.patientRow}
          accessibilityLabel={`Patient for ${item.testName}: ${item.patient?.name ?? 'Self'}. Change`}
          onPress={() => {
            setAssigningItem(item);
            setShowPatientSheet(true);
          }}>
          <View style={styles.patientBadge}>
            <Text style={styles.patientLabel}>Patient:</Text>
            <Text style={styles.patientValue}>
              {item.patient?.name ? `${item.patient.name} (${item.patient.relation})` : 'Self (Tap to change)'}
            </Text>
          </View>
          <View style={styles.changeRow}>
            <Text style={styles.changeLink}>Change</Text>
            <ChevronRight size={14} color={Colors.primary} />
          </View>
        </Pressable>
      </Animated.View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.header}>
        <Text style={styles.headerTitle} accessibilityRole="header">Lab Test Cart</Text>
        {items.length > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear cart" onPress={handleClearCart} hitSlop={12}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        )}
      </View>

      {loading && !cart ? (
        <CartItemSkeleton />
      ) : items.length === 0 ? (
        <View style={styles.emptyContainer}>
          <EmptyState
            icon={ShoppingCart}
            title="Your diagnostic cart is empty"
            subtitle="Save up to 70% on preventive health checkups with free certified home collection."
            actionLabel="Browse Tests & Health Packages"
            onAction={() => router.push({ pathname: '/tests/explore', params: { segment: 'tests' } })}
            secondaryLabel={consultOn ? 'Consult a Doctor First' : undefined}
            onSecondaryAction={() => router.push('/(tabs)/doctors')}
            style={styles.emptyStateFill}
          />
          <AccreditationBanner style={styles.emptyBanner} />
        </View>
      ) : (
        <>
          <Animated.FlatList
            data={items}
            itemLayoutAnimation={Motion.rowsMove}
            keyExtractor={(i) => i.id}
            renderItem={renderItem}
            contentContainerStyle={[styles.listContent, { paddingBottom: barHeight + 16 }]}
            ListHeaderComponent={
              <View style={styles.listHeader}>
                <View style={styles.deliveryNotice}>
                  <House size={18} color={Colors.primary} />
                  <Text style={styles.noticeText}>
                    Free home sample collection by NABL & CAP accredited partners
                  </Text>
                </View>

                {shortfall > 0 && (
                  <View style={styles.shortfallBox}>
                    <Text style={styles.shortfallText}>
                      Add tests worth <Text style={{ fontFamily: Fonts.bold }}>{formatRupees(shortfall)}</Text> more for <Text style={{ fontFamily: Fonts.bold, color: Colors.success }}>FREE</Text> home collection!
                    </Text>
                  </View>
                )}
              </View>
            }
            ListFooterComponent={
              <View style={styles.summaryCard}>
                <Text style={styles.summaryTitle}>Bill Details</Text>

                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Test Fees</Text>
                  <Text style={styles.summaryVal}>{formatRupees(subtotal)}</Text>
                </View>

                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Home Sample Collection</Text>
                  <Text style={[styles.summaryVal, collectionFee === 0 && { color: Colors.success }]}>
                    {collectionFee === 0 ? 'FREE' : formatRupees(SAMPLE_COLLECTION_FEE)}
                  </Text>
                </View>

                <View style={[styles.summaryRow, styles.totalRow]}>
                  <Text style={styles.totalLabel}>Total Payable</Text>
                  <Text style={styles.totalVal}>{formatRupees(total)}</Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  style={styles.addMoreBtn}
                  onPress={() => router.push({ pathname: '/tests/explore', params: { segment: 'tests' } })}>
                  <Text style={styles.addMoreText}>+ Add More Tests</Text>
                </Pressable>
              </View>
            }
          />

          {/* Sticky Bottom Bar */}
          <Animated.View
            entering={Motion.barIn}
            exiting={Motion.barOut}
            style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}
            onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}>
            <AccreditationBanner variant="compact" style={styles.bottomTrust} />
            <View style={styles.bottomRow}>
              <View>
                <Text style={styles.bottomTotalLabel}>Total Amount</Text>
                <Text style={styles.bottomTotal}>{formatRupees(total)}</Text>
              </View>

              <Pressable
                accessibilityRole="button"
                style={styles.checkoutBtn}
                onPress={() => pushOnce('/tests/checkout')}>
                <Text style={styles.checkoutBtnText}>Select Slot & Address</Text>
                <ChevronRight size={16} color={Colors.onPrimary} />
              </Pressable>
            </View>
          </Animated.View>
        </>
      )}

      {/* Patient Assignment Modal */}
      <PatientSheet
        visible={showPatientSheet}
        selectedId={assigningItem?.patientId}
        onSelect={handlePatientSelect}
        onClose={() => {
          setShowPatientSheet(false);
          setAssigningItem(null);
        }}
      />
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
    paddingVertical: 14,
    backgroundColor: Colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  clearText: {
    fontSize: 13,
    fontFamily: Fonts.semibold,
    color: Colors.destructive,
  },
  emptyContainer: {
    flex: 1,
  },
  emptyStateFill: {
    paddingHorizontal: 30,
  },
  emptyBanner: {
    borderBottomWidth: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.primarySubtle,
  },
  listContent: {
    padding: 16,
  },
  listHeader: {
    marginBottom: 12,
  },
  deliveryNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.tealTint,
    borderRadius: Radius.md,
    padding: 12,
    gap: 8,
  },
  noticeText: {
    fontSize: 12,
    fontFamily: Fonts.semibold,
    color: Colors.teal,
    flex: 1,
  },
  shortfallBox: {
    backgroundColor: Colors.amberTint,
    borderRadius: Radius.md,
    padding: 10,
    marginTop: 8,
  },
  shortfallText: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.warning,
    textAlign: 'center',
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
  itemName: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    lineHeight: 20,
  },
  itemPrice: {
    fontSize: 16,
    fontFamily: Fonts.bold,
    color: Colors.primary,
    marginTop: 4,
  },
  removeBtn: {
    width: 44,
    height: 44,
    marginTop: -8,
    marginRight: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  patientRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 44,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  patientBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  patientLabel: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.mutedForeground,
  },
  patientValue: {
    fontSize: 12,
    fontFamily: Fonts.semibold,
    color: Colors.foreground,
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  changeLink: {
    fontSize: 12,
    fontFamily: Fonts.semibold,
    color: Colors.primary,
  },
  summaryCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    padding: 16,
    marginTop: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  summaryTitle: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginBottom: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryLabel: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.mutedForeground,
  },
  summaryVal: {
    fontSize: 13,
    fontFamily: Fonts.semibold,
    color: Colors.foreground,
  },
  totalRow: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    marginBottom: 4,
  },
  totalLabel: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  totalVal: {
    fontSize: 18,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  addMoreBtn: {
    marginTop: 14,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: Radius.md,
  },
  addMoreText: {
    color: Colors.primary,
    fontSize: 13,
    fontFamily: Fonts.bold,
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
    paddingTop: 10,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 8,
  },
  bottomTrust: {
    paddingBottom: 8,
    marginBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bottomTotalLabel: {
    fontFamily: Fonts.regular, fontSize: 11,
    color: Colors.mutedForeground,
  },
  bottomTotal: {
    fontSize: 20,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  checkoutBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 22,
    paddingVertical: 12,
    minHeight: 44,
    flexDirection: 'row',
    gap: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutBtnText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
});
