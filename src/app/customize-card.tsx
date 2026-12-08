import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { CardEmblem, DebitCard } from '@/components/debit-card';
import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { AccountCard, StreamCard } from '@/components/wallet-cards';
import { Colors } from '@/constants/theme';
import { CARD_FINISHES, type CardFinish } from '@/db/schema';
import { setCardStyle } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import {
  CARD_SWATCHES,
  FINISH_LABELS,
  getCardContrastTokens,
  getCardFace,
  resolveCardColor,
  resolveCardFinish,
  type CardKind,
} from '@/lib/card-style';
import { triggerHaptic } from '@/lib/haptics';
import { streamRepayments } from '@/lib/stream-detail';
import { streamProgress, streamStatus } from '@/lib/streams';
import { useBudgetStore } from '@/store/budget-store';
import { useNow } from '@/store/use-now';

export default function CustomizeCardRoute() {
  return (
    <BottomSheet>
      <CustomizeCard />
    </BottomSheet>
  );
}

/** Colour and finish for one stream or account card, with a live preview. */
function CustomizeCard() {
  const close = useSheetClose();
  const params = useLocalSearchParams<{ kind?: string; id?: string }>();
  const kind: CardKind = params.kind === 'account' ? 'account' : 'stream';
  const stream = useBudgetStore((s) => (kind === 'stream' ? s.streams.find((x) => String(x.id) === params.id) : undefined));
  const account = useBudgetStore((s) => (kind === 'account' ? s.accounts.find((x) => String(x.id) === params.id) : undefined));
  const accounts = useBudgetStore((s) => s.accounts);
  const transactions = useBudgetStore((s) => s.transactions);
  const ledgerEntries = useBudgetStore((s) => s.ledgerEntries);
  const settlements = useBudgetStore((s) => s.settlements);
  const refresh = useBudgetStore((s) => s.refresh);
  const now = useNow();

  const row = stream ?? account;
  const [color, setColor] = useState(() => (row ? resolveCardColor(kind, row) : CARD_SWATCHES[0]!.hex));
  const [finish, setFinish] = useState<CardFinish>(() => resolveCardFinish(row?.cardFinish));
  const [error, setError] = useState<string | null>(null);

  if (!row) {
    return (
      <View className="px-5 pb-4">
        <AppText variant="title" className="mb-2">
          That card is gone
        </AppText>
        <AppText variant="caption">It may have been deleted.</AppText>
      </View>
    );
  }

  const save = () => {
    try {
      setCardStyle(kind, row.id, { color, finish });
      triggerHaptic('success');
      refresh();
      close();
    } catch (e) {
      triggerHaptic('error');
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  return (
    <View className="px-5">
      <AppText variant="title" className="mb-4">
        Customize Card
      </AppText>

      {/* live preview: the real card, wearing the unsaved choice */}
      <View pointerEvents="none" className="mb-6">
        {stream ? (
          <StreamCard
            stream={{ ...stream, cardColor: color, cardFinish: finish }}
            accountName={accounts.find((a) => a.id === stream.targetAccountId)?.name ?? 'Account'}
            status={streamStatus(stream, now)}
            progress={streamProgress(stream, transactions, now, streamRepayments(stream.id, transactions, ledgerEntries, settlements))}
            now={now}
            onReceive={() => {}}
            onReceiveAgain={() => {}}
          />
        ) : account ? (
          <AccountCard account={{ ...account, cardColor: color, cardFinish: finish }} />
        ) : null}
      </View>

      <AppText variant="label" className="mb-3">
        Color
      </AppText>
      <View className="mb-6 flex-row flex-wrap">
        {CARD_SWATCHES.map((sw) => {
          const selected = sw.hex === color;
          return (
            <View key={sw.hex} style={{ width: '20%' }} className="items-center py-1.5">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={sw.name}
                accessibilityState={{ selected }}
                onPress={() => {
                  triggerHaptic('selection');
                  setColor(sw.hex);
                }}
                style={{ backgroundColor: sw.hex, borderColor: selected ? Colors.ink : Colors.border }}
                className="h-11 w-11 items-center justify-center rounded-full border-2">
                {selected ? <MaterialCommunityIcons name="check" size={20} color={getCardContrastTokens(sw.hex).ink} /> : null}
              </Pressable>
            </View>
          );
        })}
      </View>

      <AppText variant="label" className="mb-3">
        Card finish
      </AppText>
      <View className="mb-5 flex-row flex-wrap justify-between gap-y-3">
        {CARD_FINISHES.map((f) => {
          const selected = f === finish;
          const face = getCardFace(color, f);
          return (
            <Pressable
              key={f}
              accessibilityRole="button"
              accessibilityLabel={FINISH_LABELS[f]}
              accessibilityState={{ selected }}
              onPress={() => {
                triggerHaptic('selection');
                setFinish(f);
              }}
              style={{ width: '48.5%' }}
              className={`rounded-[28px] border-2 p-0.5 active:opacity-80 ${selected ? 'border-ink' : 'border-transparent'}`}>
              <DebitCard face={face} height={58}>
                <CardEmblem tokens={face.tokens} />
              </DebitCard>
              <AppText variant="caption" className={`mb-1 mt-1.5 text-center ${selected ? 'text-ink' : 'text-muted'}`}>
                {FINISH_LABELS[f]}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {error ? (
        <AppText variant="caption" className="mb-3 text-center text-outflow">
          {error}
        </AppText>
      ) : null}
      <Button label="Save card" onPress={save} />
    </View>
  );
}
