import { useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, type StyleProp, type ViewStyle } from 'react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';

/**
 * A screen that keeps its focused input above the keyboard. On iOS the avoiding view measures
 * from the top of the window, so under a native header it must be told the header's height;
 * without that the content stops short by exactly that much and the last field stays covered.
 * Android resizes the window itself (adjustResize), so nothing is added there.
 */
export function KeyboardScreen({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView
      style={style}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? headerHeight : 0}>
      {children}
    </KeyboardAvoidingView>
  );
}
