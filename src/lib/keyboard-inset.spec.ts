import { describe, expect, it } from 'vitest';

import { coveredByKeyboard, keyboardOverlap } from './keyboard-inset';

describe('coveredByKeyboard', () => {
  it('adds the navigation bar back on Android, which React Native leaves out of the height', () => {
    expect(coveredByKeyboard(300, 48, 'android')).toBe(348);
  });

  it('takes the iOS height as is: it already reaches the bottom of the screen', () => {
    expect(coveredByKeyboard(336, 34, 'ios')).toBe(336);
  });

  it('covers nothing when the keyboard is closed', () => {
    expect(coveredByKeyboard(0, 48, 'android')).toBe(0);
    expect(coveredByKeyboard(0, 34, 'ios')).toBe(0);
  });
});

describe('keyboardOverlap', () => {
  it('shifts by the whole keyboard when the window did not resize (edge-to-edge, iOS)', () => {
    expect(keyboardOverlap(348, 800, 800)).toBe(348);
  });

  it('shifts by nothing when the OS already resized the window: no double shift', () => {
    expect(keyboardOverlap(348, 800, 452)).toBe(0);
  });

  it('shifts only by the remainder when the OS resized part of the way', () => {
    expect(keyboardOverlap(348, 800, 500)).toBe(48);
  });

  it('never goes negative', () => {
    expect(keyboardOverlap(300, 800, 400)).toBe(0);
    expect(keyboardOverlap(0, 800, 800)).toBe(0);
  });

  it('waits for the first layout before shifting anything', () => {
    expect(keyboardOverlap(348, 0, 0)).toBe(0);
    expect(keyboardOverlap(348, 800, 0)).toBe(0);
  });
});
