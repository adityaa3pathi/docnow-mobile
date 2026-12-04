import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CartCheckout } from '@/components/checkout/cart-checkout';
import { Colors, Fonts } from '@/constants/theme';

/**
 * The Cart tab. It renders the same cart and checkout as /shop/cart, so an item added anywhere
 * (a test page, Home, support chat, a prescription) shows here and in the tab badge at once.
 */
export default function TestsCartScreen() {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.headerTitle} accessibilityRole="header">
          Lab Test Cart
        </Text>
      </View>
      <CartCheckout embedded />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surfaceSubtle,
  },
  header: {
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
});
