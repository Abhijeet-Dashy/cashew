import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeScrims } from '@/components/edge-scrims';
import { KeyboardSafeModal } from '@/components/KeyboardSafeModal';
import { KeyboardSafeSheet } from '@/components/KeyboardSafeSheet';
import { RowDivider, SettingsGroup, SettingsRow, SettingsToggle } from '@/components/settings/primitives';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/fields';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Colors, Pastels } from '@/constants/theme';
import {
  exportBackupJson,
  exportLedgerCsv,
  exportTransactionsCsv,
  resetEverything,
  restoreFromFile,
} from '@/lib/data-transfer';
import { FinanceError } from '@/lib/accounting';
import { triggerHaptic } from '@/lib/haptics';
import { ACCENT_SWATCHES, DISPLAY_NAME_MAX, LAST_USED, ordinal, SURFACE_PALETTES } from '@/lib/settings';
import type { SurfaceTheme } from '@/db/schema';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';

type Sheet = 'name' | 'day' | 'account' | 'reset' | null;
type Status = { kind: 'ok' | 'error'; text: string } | null;

const RESET_WORD = 'RESET';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const accounts = useBudgetStore((s) => s.accounts);
  const streams = useBudgetStore((s) => s.streams);
  const categories = useBudgetStore((s) => s.categories);
  const refresh = useBudgetStore((s) => s.refresh);

  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const closeSheet = () => setSheet(null);

  /** Applies a settings change; a rejected value is shown instead of crashing. */
  const change = (patch: Parameters<typeof update>[0]): boolean => {
    try {
      update(patch);
      setStatus(null);
      return true;
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof FinanceError ? e.message : 'Couldn’t save that setting.' });
      return false;
    }
  };

  const run = async (task: () => Promise<string | null | void>) => {
    setBusy(true);
    setStatus(null);
    try {
      const done = await task();
      if (done) setStatus({ kind: 'ok', text: done });
    } catch (e) {
      triggerHaptic('error');
      setStatus({ kind: 'error', text: e instanceof FinanceError ? e.message : 'Something went wrong. Nothing was changed.' });
    } finally {
      setBusy(false);
    }
  };

  const topLevel = categories.filter((c) => c.parentCategoryId === null).length;
  const subs = categories.length - topLevel;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const pinned = accounts.find((a) => String(a.id) === settings.defaultAccountMode);
  const defaultAccountLabel = pinned ? pinned.name : 'Last used';

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 68, paddingBottom: insets.bottom + 48, paddingHorizontal: 20 }}>
        {/* ── Profile ─────────────────────────────────────────────── */}
        <SettingsGroup title="Profile">
          <SettingsRow icon="account-outline" tint={Pastels.lavender} label="Display name" value={settings.displayName} onPress={() => setSheet('name')} />
          <RowDivider />
          <SettingsRow icon="calendar-blank-outline" tint={Pastels.dustyBlue} label="Monthly reset day" value={`${ordinal(settings.cycleResetDay)} of every month`} onPress={() => setSheet('day')} />
          <RowDivider />
          <SettingsRow icon="wallet-outline" tint={Pastels.sage} label="Default Quick Add account" value={defaultAccountLabel} onPress={() => setSheet('account')} />
        </SettingsGroup>

        {/* ── Manage money ────────────────────────────────────────── */}
        <SettingsGroup title="Manage money">
          <SettingsRow icon="credit-card-outline" tint={Pastels.dustyBlue} label="Accounts" pill={plural(accounts.length, 'account', 'accounts')} onPress={() => router.push('/accounts')} />
          <RowDivider />
          <SettingsRow icon="trending-up" tint={Pastels.sage} label="Streams (sources)" pill={plural(streams.length, 'stream', 'streams')} onPress={() => router.push('/streams')} />
          <RowDivider />
          <SettingsRow
            icon="view-grid-outline"
            tint={Pastels.sand}
            label="Categories & subcategories"
            pill={subs > 0 ? `${plural(topLevel, 'category', 'categories')} · ${subs} sub` : plural(topLevel, 'category', 'categories')}
            onPress={() => router.push('/categories')}
          />
        </SettingsGroup>

        {/* ── Appearance & feel ───────────────────────────────────── */}
        <SettingsGroup title="Appearance & feel">
          <View className="px-4 pb-4 pt-4">
            <AppText className="mb-3 font-semibold">Dark surface</AppText>
            <SegmentedControl<SurfaceTheme>
              value={settings.surfaceTheme}
              onChange={(v) => change({ surfaceTheme: v })}
              options={(Object.keys(SURFACE_PALETTES) as SurfaceTheme[]).map((k) => ({ value: k, label: SURFACE_PALETTES[k].label }))}
            />
          </View>
          <RowDivider />
          <View className="px-4 pb-4 pt-4">
            <View className="mb-3 flex-row items-center justify-between">
              <AppText className="font-semibold">Accent style</AppText>
              {/* live preview: the same fill + text pairing every primary button uses */}
              <View className="h-8 items-center justify-center rounded-full bg-surfaceInverse px-4">
                <AppText className="font-semibold text-xs text-textOnInverse">Preview</AppText>
              </View>
            </View>
            <View className="flex-row flex-wrap gap-3">
              {ACCENT_SWATCHES.map((sw) => {
                const selected = sw.hex.toUpperCase() === settings.accentColor.toUpperCase();
                return (
                  <Pressable
                    key={sw.hex}
                    accessibilityRole="button"
                    accessibilityLabel={sw.name}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      triggerHaptic('light');
                      change({ accentColor: sw.hex });
                    }}
                    style={{ backgroundColor: sw.hex, borderColor: selected ? Colors.ink : 'transparent' }}
                    className="h-10 w-10 items-center justify-center rounded-full border-2">
                    {selected ? <MaterialCommunityIcons name="check" size={20} color={Colors.textOnInverse} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
          <RowDivider />
          <View className="px-4 pb-4 pt-4">
            <AppText className="mb-3 font-semibold">Home card stack order</AppText>
            <SegmentedControl<'first' | 'last'>
              value={settings.stackFrontOrder}
              onChange={(v) => change({ stackFrontOrder: v })}
              options={[
                { value: 'first', label: 'Primary card in front' },
                { value: 'last', label: 'Latest card in front' },
              ]}
            />
          </View>
          <RowDivider />
          <SettingsToggle
            icon="cellphone"
            label="Haptic feedback"
            hint="Gentle taps as you use the app"
            value={settings.hapticsEnabled}
            onChange={(v) => {
              if (change({ hapticsEnabled: v }) && v) triggerHaptic('light');
            }}
          />
          <RowDivider />
          <SettingsToggle
            icon="swap-vertical"
            label="Before → After impact toast"
            hint="Shows what a save did to your balance"
            value={settings.showImpactToast}
            onChange={(v) => change({ showImpactToast: v })}
          />
          <RowDivider />
          <SettingsToggle
            icon="eye-off-outline"
            label="Hide account total"
            hint="Displays •••• instead of your total Accounts balance"
            value={settings.hideAccountTotal}
            onChange={(v) => change({ hideAccountTotal: v })}
          />
        </SettingsGroup>

        {/* ── Data & backup ───────────────────────────────────────── */}
        <SettingsGroup title="Data & backup">
          <SettingsRow icon="receipt-text-outline" label="Export transactions (CSV)" hint="Every expense, income, transfer and settlement" disabled={busy} onPress={() => run(exportTransactionsCsv)} />
          <RowDivider />
          <SettingsRow icon="account-multiple-outline" label="Export ledger (CSV)" hint="Splits, lent and borrowed, with every payment" disabled={busy} onPress={() => run(exportLedgerCsv)} />
          <RowDivider />
          <SettingsRow icon="cloud-upload-outline" label="Back up all data (JSON)" hint="Accounts, categories, history, splits and settings" disabled={busy} onPress={() => run(exportBackupJson)} />
          <RowDivider />
          <SettingsRow icon="cloud-download-outline" label="Restore from JSON" hint="Replaces everything on this phone" disabled={busy} onPress={() => run(restoreFromFile)} />
          <RowDivider />
          <SettingsRow icon="trash-can-outline" label="Reset all data" hint="Erases everything and starts over" destructive disabled={busy} noChevron onPress={() => setSheet('reset')} />
        </SettingsGroup>

        {status ? (
          <AppText variant="caption" className={`mb-4 text-center ${status.kind === 'error' ? 'text-outflow' : 'text-inflow'}`}>
            {status.text}
          </AppText>
        ) : null}
        <AppText variant="caption" className="text-center">
          Your data stays on this phone unless you share it.
        </AppText>
      </ScrollView>

      {/* scrolled rows dissolve into the canvas under the header and above the bottom edge */}
      <EdgeScrims bottomHeight={72} />

      {/* ── sticky compact header ───────────────────────────────── */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          className="mx-5 h-11 flex-row items-center gap-3 self-start active:opacity-70">
          <View className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface">
            <MaterialCommunityIcons name="arrow-left" size={20} color={Colors.ink} />
          </View>
          <AppText variant="title" className="font-bold">
            Settings
          </AppText>
        </Pressable>
      </View>

      {/* ── sheets ──────────────────────────────────────────────── */}
      <NameDialog
        visible={sheet === 'name'}
        initial={settings.displayName}
        onClose={closeSheet}
        onSave={(name) => {
          if (change({ displayName: name })) {
            triggerHaptic('success');
            closeSheet();
          }
        }}
      />

      <KeyboardSafeSheet visible={sheet === 'day'} onClose={closeSheet} maxHeightFraction={0.7}>
        <SheetBody title="Monthly reset day" caption="Budgets, account limits and Safe to Spend start a fresh month on this day. Anything you’ve already spent is kept.">
          <View className="flex-row flex-wrap">
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => {
              const selected = d === settings.cycleResetDay;
              return (
                <View key={d} style={{ width: `${100 / 7}%` }} className="p-1">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${ordinal(d)} of the month`}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      triggerHaptic('selection');
                      if (change({ cycleResetDay: d })) {
                        refresh(); // every category's cycle just moved
                        closeSheet();
                      }
                    }}
                    className={`h-11 items-center justify-center rounded-xl border active:opacity-70 ${selected ? 'border-surfaceInverse bg-surfaceInverse' : 'border-border bg-surface'}`}>
                    <AppText className={`font-semibold text-sm ${selected ? 'text-textOnInverse' : 'text-ink'}`}>{d}</AppText>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </SheetBody>
      </KeyboardSafeSheet>

      <KeyboardSafeSheet visible={sheet === 'account'} onClose={closeSheet} maxHeightFraction={0.7}>
        <SheetBody title="Default Quick Add account" caption="Quick Add and Settle start on this account.">
          <View className="gap-2.5">
            {[{ id: LAST_USED, name: 'Last used', hint: 'Whichever you spent from or received into last' }, ...accounts.map((a) => ({ id: String(a.id), name: a.name, hint: undefined as string | undefined }))].map((o) => {
              const selected = settings.defaultAccountMode === o.id;
              return (
                <Pressable
                  key={o.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    triggerHaptic('selection');
                    if (change({ defaultAccountMode: o.id })) closeSheet();
                  }}
                  className={`flex-row items-center gap-3 rounded-2xl border bg-surface px-4 py-3 active:opacity-70 ${selected ? 'border-muted' : 'border-border'}`}>
                  <View className="flex-1">
                    <AppText className="font-semibold">{o.name}</AppText>
                    {o.hint ? <AppText variant="caption">{o.hint}</AppText> : null}
                  </View>
                  {selected ? (
                    <View className="h-6 w-6 items-center justify-center rounded-full bg-surfaceInverse">
                      <MaterialCommunityIcons name="check" size={16} color={Colors.textOnInverse} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </SheetBody>
      </KeyboardSafeSheet>

      <ResetDialog
        visible={sheet === 'reset'}
        onClose={closeSheet}
        onConfirm={() => {
          closeSheet();
          run(async () => {
            resetEverything();
            triggerHaptic('success');
          });
        }}
      />
    </View>
  );
}

function SheetBody({ title, caption, children, className = 'px-5' }: { title: string; caption?: string; children: ReactNode; className?: string }) {
  return (
    <View className={className}>
      <AppText variant="title" className="mb-1">
        {title}
      </AppText>
      {caption ? (
        <AppText variant="caption" className="mb-4">
          {caption}
        </AppText>
      ) : (
        <View className="mb-3" />
      )}
      {children}
    </View>
  );
}

function NameDialog({ visible, initial, onClose, onSave }: { visible: boolean; initial: string; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial);
  // Re-seed with the saved name each time the dialog opens (reset while rendering, not in an effect).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setName(initial);
  }
  return (
    <KeyboardSafeModal visible={visible} onClose={onClose}>
      <SheetBody title="Display name" caption="Shown in your Home greeting." className="">
        <View className="mb-4">
          <TextField value={name} onChangeText={setName} placeholder="Your name" maxLength={DISPLAY_NAME_MAX} autoFocus />
        </View>
        <Button label="Save" onPress={() => onSave(name)} disabled={name.trim() === ''} />
      </SheetBody>
    </KeyboardSafeModal>
  );
}

/** Two deliberate steps — read the warning, then type RESET — before anything is erased. */
function ResetDialog({ visible, onClose, onConfirm }: { visible: boolean; onClose: () => void; onConfirm: () => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState('');
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setStep(1);
      setTyped('');
    }
  }
  const armed = typed.trim().toUpperCase() === RESET_WORD;

  return (
    <KeyboardSafeModal visible={visible} onClose={onClose}>
      {step === 1 ? (
        <SheetBody className="" title="Reset all data?" caption="This erases every account, category, stream, transaction, split and setting on this phone, and takes you back to setup. It can’t be undone.">
          <AppText variant="caption" className="mb-5">
            Tip: use “Back up all data (JSON)” first if you might want it back.
          </AppText>
          <Button
            label="Continue"
            variant="ghost"
            onPress={() => setStep(2)}
          />
          <Button label="Keep my data" onPress={onClose} className="mt-3" />
        </SheetBody>
      ) : (
        <SheetBody className="" title="Are you absolutely sure?" caption={`Type ${RESET_WORD} to confirm. Everything will be erased.`}>
          <View className="mb-4">
            <TextField value={typed} onChangeText={setTyped} placeholder={RESET_WORD} maxLength={10} autoFocus />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !armed }}
            disabled={!armed}
            onPress={() => {
              triggerHaptic('warning');
              onConfirm();
            }}
            className={`mb-3 h-14 items-center justify-center rounded-full border border-outflow active:opacity-70 ${armed ? '' : 'opacity-40'}`}>
            <AppText className="font-semibold text-outflow">Erase everything</AppText>
          </Pressable>
          <Button label="Cancel" onPress={onClose} />
        </SheetBody>
      )}
    </KeyboardSafeModal>
  );
}
