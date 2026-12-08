import { beforeEach, describe, expect, test, vi } from 'vitest';

import { DEFAULT_SETTINGS, type AppSettings } from './settings';
import { triggerHaptic, type HapticKind } from './haptics';
import { useSettingsStore } from '@/store/settings';

const haptics = vi.hoisted(() => ({
  selectionAsync: vi.fn(() => Promise.resolve()),
  impactAsync: vi.fn(() => Promise.resolve()),
  notificationAsync: vi.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));
vi.mock('expo-haptics', () => haptics);

const KINDS: HapticKind[] = ['selection', 'light', 'medium', 'success', 'warning', 'error'];
const setSettings = (patch: Partial<AppSettings>) => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...patch } });
const totalCalls = () => haptics.selectionAsync.mock.calls.length + haptics.impactAsync.mock.calls.length + haptics.notificationAsync.mock.calls.length;

describe('triggerHaptic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setSettings({});
  });

  test('is a complete no-op when hapticsEnabled is false — for every kind', () => {
    setSettings({ hapticsEnabled: false });
    for (const k of KINDS) triggerHaptic(k);
    expect(totalCalls()).toBe(0);
  });

  test('fires the right native call for each kind when enabled', () => {
    triggerHaptic('selection');
    expect(haptics.selectionAsync).toHaveBeenCalledTimes(1);
    triggerHaptic('light');
    triggerHaptic('medium');
    expect(haptics.impactAsync.mock.calls).toEqual([['light'], ['medium']]);
    triggerHaptic('success');
    triggerHaptic('warning');
    triggerHaptic('error');
    expect(haptics.notificationAsync.mock.calls).toEqual([['success'], ['warning'], ['error']]);
  });

  test('flipping the setting takes effect immediately, both ways', () => {
    setSettings({ hapticsEnabled: false });
    triggerHaptic('light');
    expect(totalCalls()).toBe(0);
    setSettings({ hapticsEnabled: true });
    triggerHaptic('light');
    expect(totalCalls()).toBe(1);
  });

  test('a device with no haptic engine (rejecting promise) never throws', async () => {
    haptics.impactAsync.mockImplementationOnce(() => Promise.reject(new Error('unsupported')));
    expect(() => triggerHaptic('light')).not.toThrow();
    await Promise.resolve();
  });

  test('nothing outside the helper talks to expo-haptics directly', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const offenders: string[] = [];
    let scanned = 0;
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) {
          scanned++;
          if (!/haptics(\.spec)?\.ts$/.test(name) && readFileSync(p, 'utf8').includes("from 'expo-haptics'")) offenders.push(p);
        }
      }
    };
    walk(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    expect(scanned).toBeGreaterThan(60); // the walk really covered the source tree
    expect(offenders).toEqual([]);
  });
});
