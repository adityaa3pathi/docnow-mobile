import { vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Screens rendered without FeaturesProvider read every dark-launched feature as on (see
// lib/features.tsx); flag tests render the provider or switch this off.
(globalThis as { __DOCNOW_FEATURES_ON_WITHOUT_PROVIDER__?: boolean }).__DOCNOW_FEATURES_ON_WITHOUT_PROVIDER__ = true;

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn().mockResolvedValue(undefined),
  deleteItemAsync: vi.fn().mockResolvedValue(undefined),
}));

// expo-constants needs native expo-modules-core; screens read only the app version from it.
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.2.0' } } }));

vi.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  impactAsync: vi.fn().mockResolvedValue(undefined),
  selectionAsync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
  SafeAreaView: ({ children }: any) => children,
}));

vi.mock('@livekit/react-native', () => ({
  useRemoteParticipants: () => [],
  useRoomContext: () => null,
  VideoView: () => null,
  AudioTrack: () => null,
}));


// Icons and SVG are native modules; in jsdom an icon renders as an empty element so screens still mount.
vi.mock('lucide-react-native', async () => {
  const { createElement } = await import('react');
  const { View } = await import('react-native');
  const Icon = (props: { testID?: string }) => createElement(View, { testID: props.testID });
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, key) => (key === 'then' ? undefined : key === '__esModule' ? true : Icon),
    has: () => true,
  });
});

vi.mock('react-native-svg', async () => {
  const { createElement } = await import('react');
  const { View } = await import('react-native');
  const Group = ({ children }: { children?: unknown }) => createElement(View, null, children as never);
  const Shape = () => null;
  return { __esModule: true, default: Group, Svg: Group, G: Group, Defs: Group, LinearGradient: Group, Stop: Shape, Circle: Shape, Path: Shape, Rect: Shape, Line: Shape, Polyline: Shape, Text: Shape };
});

vi.mock('expo-linear-gradient', async () => {
  const { createElement } = await import('react');
  const { View } = await import('react-native');
  return {
    LinearGradient: ({ children, style, testID }: { children?: unknown; style?: unknown; testID?: string }) =>
      createElement(View, { style: style as never, testID }, children as never),
  };
});

// Sentry is a native module. Without EXPO_PUBLIC_SENTRY_DSN lib/monitoring never calls it, and
// monitoring tests set the DSN and assert on these mocks.
vi.mock('@sentry/react-native', () => ({
  init: vi.fn(),
  setTags: vi.fn(),
  setUser: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));
