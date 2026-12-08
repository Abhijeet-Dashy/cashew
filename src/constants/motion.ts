/**
 * The app's one motion vocabulary: every spring, timing and press scale lives here, so all
 * interactions share the same weight and rhythm. Animate `transform` and `opacity` wherever you can.
 */
import { Easing, LinearTransition } from 'react-native-reanimated';

/** Tab pill switches, press feedback, filter chips. */
export const SPRING_SNAPPY = { damping: 22, stiffness: 280, mass: 0.85 } as const;
/** Bottom sheets, the keypad, pickers, the card customizer, dialogs. */
export const SPRING_SHEET = { damping: 26, stiffness: 240, mass: 0.9 } as const;
/** The wallet-style card stack opening and closing. */
export const SPRING_STACK = { damping: 24, stiffness: 210, mass: 0.95 } as const;
/** The Before → After toast arriving. */
export const SPRING_TOAST = { damping: 20, stiffness: 260, mass: 0.8 } as const;

/** Backdrops, fades and keyboard following. */
export const TIMING_FAST = { duration: 180, easing: Easing.out(Easing.cubic) } as const;
/** Dismissals. */
export const TIMING_EXIT = { duration: 160, easing: Easing.in(Easing.cubic) } as const;

/** How far a pressed element shrinks. */
export const PRESS_SCALE = { fab: 0.9, tab: 0.94, control: 0.96, card: 0.98 } as const;

/** `SPRING_SNAPPY` as a layout transition, for the few places where neighbours must slide. */
export const LAYOUT_SNAPPY = LinearTransition.springify()
  .damping(SPRING_SNAPPY.damping)
  .stiffness(SPRING_SNAPPY.stiffness)
  .mass(SPRING_SNAPPY.mass);
