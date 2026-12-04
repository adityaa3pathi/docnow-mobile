import { Colors, Fonts } from './theme';

/** The one look for every stack's native header: white bar, no shadow, purple back arrow, ink title in Inter 600. */
export const StackHeader = {
  headerShown: true,
  headerTintColor: Colors.primary,
  headerTitleStyle: { color: Colors.ink, fontFamily: Fonts.semibold },
  headerStyle: { backgroundColor: Colors.surface },
  headerShadowVisible: false,
  headerBackTitle: 'Back',
} as const;
