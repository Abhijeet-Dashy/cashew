import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { Pressable, View } from 'react-native';

import { KeyboardSafeSheet } from '@/components/KeyboardSafeSheet';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Numpad } from '@/components/ui/numpad';
import { Colors } from '@/constants/theme';
import { Typography } from '@/constants/typography';
import { formatAmountInput, parseAmountInput } from '@/lib/money';
import type { NumpadKey } from '@/lib/numpad';

type AmountPadSheetProps = {
  visible: boolean;
  /** The raw typed string, e.g. "1250.5". */
  raw: string;
  onKey: (key: NumpadKey) => void;
  /** "Next" the first time through, "Done" when editing an amount that's already there. */
  confirmLabel: 'Next' | 'Done';
  /** Confirm (the button) — the amount stays as typed. */
  onConfirm: () => void;
  /** Dismiss without the button (✕, handle, backdrop, Android back) — the amount also stays as typed. */
  onDismiss: () => void;
};

/** Step 1 of Add Transaction: the keypad, with the live amount in big tabular numerals above it. */
export function AmountPadSheet({ visible, raw, onKey, confirmLabel, onConfirm, onDismiss }: AmountPadSheetProps) {
  const empty = raw === '';
  return (
    // Already up when the screen slides in; leaves on the sheet spring to reveal the form.
    <KeyboardSafeSheet visible={visible} onClose={onDismiss} scroll={false} animateOnMount={false} springExit>
      <View className="flex-row items-center px-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close keypad"
          hitSlop={8}
          onPress={() => {
            triggerHaptic('selection');
            onDismiss();
          }}
          className="h-10 w-10 items-center justify-center rounded-full active:bg-surface">
          <MaterialCommunityIcons name="close" size={22} color={Colors.muted} />
        </Pressable>
        <AppText variant="label" className="flex-1 pr-10 text-center">
          Amount
        </AppText>
      </View>

      <View className="items-center px-5 pb-4 pt-2">
        <AppText
          adjustsFontSizeToFit
          numberOfLines={1}
          accessibilityLabel={`Amount ${empty ? 'zero' : raw} rupees`}
          style={[Typography.figureBold, { lineHeight: 74 }]}
          className={`font-bold text-6xl ${empty ? 'text-muted' : 'text-ink'}`}>
          ₹{formatAmountInput(raw)}
        </AppText>
      </View>

      <Numpad onKey={onKey} />

      <View className="mt-2 px-5">
        <Button label={confirmLabel} disabled={parseAmountInput(raw) === null} onPress={onConfirm} />
      </View>
    </KeyboardSafeSheet>
  );
}
