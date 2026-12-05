import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius } from '@/constants/theme';
import { addressesApi } from '@/lib/tests/api';
import type { Address } from '@/lib/tests/types';
import { AddressSheet as MapAddressSheet } from '@/components/checkout/address-sheet';
import type { SavedAddress } from '@/lib/checkout';

interface Props {
  visible: boolean;
  selectedId?: string | null;
  onSelect: (address: Address) => void;
  onClose: () => void;
}

export function AddressSheet({ visible, selectedId, onSelect, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);

  const fetchAddresses = React.useCallback(async () => {
    try {
      setLoading(true);
      const list = await addressesApi.list();
      setAddresses(list.filter((a) => !a.isDeleted));
    } catch {
      Alert.alert('Error', 'Unable to fetch saved addresses');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    addressesApi
      .list()
      .then((list) => {
        if (!cancelled) {
          setAddresses((list || []).filter((a) => !a.isDeleted));
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  /** Saved from the map sheet: refresh the list and pick the new address, as the old form did. */
  const added = async (saved: SavedAddress) => {
    setIsAdding(false);
    let chosen: Address = { ...saved, userId: '', isDeleted: false };
    try {
      const list = (await addressesApi.list()).filter((a) => !a.isDeleted);
      setAddresses(list);
      chosen = list.find((a) => a.id === saved.id) ?? chosen;
    } catch {
      // The new address is still usable; the list refreshes next time the sheet opens.
    }
    onSelect(chosen);
    onClose();
  };

  const handleDeleteAddress = (a: Address) => {
    Alert.alert('Delete Address', `Remove this address?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await addressesApi.delete(a.id);
            await fetchAddresses();
          } catch (err: any) {
            Alert.alert('Cannot Delete', err?.response?.data?.message || 'Could not remove address');
          }
        },
      },
    ]);
  };

  return (
    <>
    <Modal visible={visible && !isAdding} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Sample Pickup Address</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Done">
              <Text style={styles.closeBtn}>Done</Text>
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={Colors.primary} size="large" />
            </View>
          ) : (
            <ScrollView style={styles.listScroll}>
              {addresses.map((a) => {
                const isSelected = a.id === selectedId;
                return (
                  <View key={a.id} style={[styles.card, isSelected && styles.cardSelected]}>
                    <Pressable
                      style={styles.cardInfo}
                      onPress={() => {
                        onSelect(a);
                        onClose();
                      }}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.addressLine}>{a.line1}</Text>
                        <Text style={styles.addressSub}>
                          {a.city} — {a.pincode}
                        </Text>
                      </View>
                      {isSelected && (
                        <View style={styles.checkBadge}>
                          <Text style={styles.checkText}>✓</Text>
                        </View>
                      )}
                    </Pressable>

                    <View style={styles.cardActions}>
                      <Pressable onPress={() => handleDeleteAddress(a)} hitSlop={8}>
                        <Text style={[styles.actionLink, { color: Colors.destructive }]}>Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              <Pressable style={styles.addBtn} onPress={() => setIsAdding(true)} accessibilityRole="button" accessibilityLabel="Add a new address">
                <Text style={styles.addBtnText}>+ Add New Address</Text>
              </Pressable>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
    {/* Pick the spot on the map (search, my location or the pin), then the house details: as on the website. */}
    {visible && isAdding ? <MapAddressSheet onClose={() => setIsAdding(false)} onSaved={added} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.card,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.foreground,
  },
  closeBtn: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.primary,
  },
  loadingBox: {
    padding: 40,
    alignItems: 'center',
  },
  listScroll: {
    padding: 16,
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: 14,
    marginBottom: 12,
  },
  cardSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  cardInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addressLine: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.foreground,
    lineHeight: 21,
  },
  addressSub: {
    fontSize: 13,
    color: Colors.mutedForeground,
    marginTop: 3,
  },
  checkBadge: {
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  checkText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  actionLink: {
    fontSize: 13,
    fontWeight: '600',
  },
  addBtn: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: 'dashed',
    borderRadius: Radius.lg,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 20,
  },
  addBtnText: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '600',
  },
  formScroll: {
    padding: 20,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.foreground,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.foreground,
    backgroundColor: Colors.cardMuted,
  },
  inputWithSpinner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  helperNote: {
    fontSize: 12,
    color: Colors.mutedForeground,
    marginTop: 10,
    lineHeight: 18,
  },
  saveBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 30,
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
