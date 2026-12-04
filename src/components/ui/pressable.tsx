import {
  Pressable as NativePressable,
  type PressableProps as NativePressableProps,
  type PressableStateCallbackType,
  StyleSheet,
} from 'react-native';

export type PressableProps = NativePressableProps & {
  /** Dim while held (the default). Off for backdrops and other surfaces that are not buttons. */
  feedback?: boolean;
};

/**
 * React Native's Pressable with a pressed state: anything tappable dims while a finger is on it, so
 * a tap always feels taken. A `style` that is already a function of `pressed` keeps its own look.
 */
export function Pressable({ style, feedback = true, ...props }: PressableProps) {
  const pressedStyle =
    typeof style === 'function' || !feedback
      ? style
      : ({ pressed }: PressableStateCallbackType) => [style, pressed && styles.pressed];
  return <NativePressable style={pressedStyle} {...props} />;
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
});
