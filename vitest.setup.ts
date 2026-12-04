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

// Pulls in the Expo runtime; nothing here needs the bar itself.
vi.mock('expo-status-bar', () => ({ StatusBar: () => null, setStatusBarStyle: vi.fn() }));
// Native-only; the call room keeps the screen on with it.
vi.mock('expo-keep-awake', () => ({ useKeepAwake: vi.fn(), activateKeepAwakeAsync: vi.fn(), deactivateKeepAwake: vi.fn() }));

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

// Crash reporting never starts in tests (lib/report checks NODE_ENV); this keeps the native SDK out.
vi.mock('@sentry/react-native', () => {
  const scope = { setLevel: vi.fn(), setTags: vi.fn(), setContext: vi.fn() };
  return {
    init: vi.fn(),
    setUser: vi.fn(),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    withScope: vi.fn((fn: (s: typeof scope) => void) => fn(scope)),
  };
});

// expo-updates needs native expo-modules-core; crash reports read only its ids.
vi.mock('expo-updates', () => ({
  isEnabled: false,
  updateId: null,
  channel: null,
  runtimeVersion: null,
  checkForUpdateAsync: vi.fn(),
  fetchUpdateAsync: vi.fn(),
}));

// The header-height context lives in expo-router's bundled react-navigation, whose sources do not
// parse in jsdom. Screens outside a navigator read undefined from it, as here.
vi.mock('expo-router/react-navigation', async () => {
  const { createContext } = await import('react');
  return { HeaderHeightContext: createContext<number | undefined>(undefined) };
});

// Reanimated needs its native runtime and Babel plugin. In jsdom its animated views are plain
// views (entering/exiting/layout dropped) and every animation preset is an inert builder.
vi.mock('react-native-reanimated', async () => {
  const { createElement, forwardRef } = await import('react');
  const RN = await import('react-native');
  const plain = (Component: unknown) =>
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    forwardRef(({ entering, exiting, layout, itemLayoutAnimation, ...rest }: Record<string, unknown>, ref) =>
      createElement(Component as never, { ...rest, ref } as never),
    );
  const builder: unknown = new Proxy(function preset() {}, {
    get: (_t, key) => (key === 'then' ? undefined : () => builder),
    apply: () => builder,
  });
  const Animated = { View: plain(RN.View), Text: plain(RN.Text), ScrollView: plain(RN.ScrollView), FlatList: plain(RN.FlatList) };
  return new Proxy({ __esModule: true, default: Animated, ...Animated, useReducedMotion: () => false } as Record<string, unknown>, {
    get: (target, key) => (key in target ? target[key as string] : typeof key === 'string' && /^[A-Z]/.test(key) ? builder : undefined),
    has: () => true,
  });
});
