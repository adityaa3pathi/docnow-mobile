import { FadeIn, FadeInUp, FadeOut, FadeOutUp, LinearTransition, SlideInDown, SlideOutDown } from 'react-native-reanimated';

/**
 * The app's few motions, kept short so nothing waits on them. Reanimated follows the system's
 * Reduce Motion setting for each of these (its default), so they simply do not play there.
 */
export const Motion = {
  /** A sticky bar at the bottom of the screen (cart, checkout, Continue to payment). */
  barIn: SlideInDown.duration(220),
  barOut: SlideOutDown.duration(180),
  /** A list row being added or removed, and the rows below closing the gap. */
  rowIn: FadeIn.duration(180),
  rowOut: FadeOut.duration(160),
  rowsMove: LinearTransition.duration(200),
  /** A banner that drops in from the top (notification toast). */
  bannerIn: FadeInUp.duration(220),
  bannerOut: FadeOutUp.duration(180),
};
