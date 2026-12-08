import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { CardAmount, CardEmblem, CardText, DebitCard } from '@/components/debit-card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Colors } from '@/constants/theme';
import type { Account, Stream } from '@/db/schema';
import { CARD_INK_DARK, cardReference, getCardFace, resolveCardColor, resolveCardFinish, type CardContrastTokens, type CardKind } from '@/lib/card-style';
import { triggerHaptic } from '@/lib/haptics';
import { formatINR } from '@/lib/money';
import { formatShortDate, type StreamProgress, type StreamStatus } from '@/lib/streams';

export const STREAM_CARD_HEIGHT = 150;
/** Enough of each stacked card to show its name, balance, account and Received button. */
export const STREAM_CARD_PEEK = 84;
export const ACCOUNT_CARD_HEIGHT = 140;

const ACCOUNT_TYPE_LABEL = { bank: 'Bank / UPI', cash: 'Cash', savings: 'Savings' } as const;

/** Long-press on any stream or account card: haptic, then the Customize Card sheet. */
export function openCardCustomizer(kind: CardKind, id: number) {
  triggerHaptic('medium');
  router.push({ pathname: '/customize-card', params: { kind, id: String(id) } });
}

/** "Over" flag on a card: a solid chip, since amber text alone would vanish on bright colours. */
function OverChip({ label, tokens }: { label: string; tokens: CardContrastTokens }) {
  const iconColor = tokens.pillBg === CARD_INK_DARK ? Colors.alert : tokens.pillInk;
  return (
    <View style={{ backgroundColor: tokens.pillBg }} className="flex-row items-center gap-1 rounded-full px-2 py-0.5">
      <MaterialCommunityIcons name="alert-circle" size={11} color={iconColor} />
      <CardText color={tokens.pillInk} font="semibold" size={10}>
        {label}
      </CardText>
    </View>
  );
}

/**
 *   [chip] Bank name                    ₹12,400
 *   (icon) Bank / UPI
 *                                     •••• 0001
 *   ━━━━━━──────────  (only with a monthly limit)
 */
export function AccountCard({ account }: { account: Account }) {
  const face = getCardFace(resolveCardColor('account', account), resolveCardFinish(account.cardFinish));
  const { tokens } = face;
  const limit = account.monthlySpendingLimit;
  const spent = Math.max(0, account.currentMonthSpent);
  return (
    <DebitCard face={face} height={ACCOUNT_CARD_HEIGHT}>
      <View className="flex-row items-center gap-3">
        <CardEmblem tokens={tokens} />
        <CardAmount paise={account.balance} tokens={tokens} size={24} adjustsFontSizeToFit style={{ flex: 1, textAlign: 'right' }} />
      </View>

      <View className="flex-1 justify-end">
        <CardText color={tokens.ink} font="semibold" size={15} numberOfLines={1}>
          {account.name}
        </CardText>
        <View className="mt-1 flex-row items-center gap-1.5">
          <CategoryIcon name={account.icon} size={13} color={tokens.ink} />
          <CardText color={tokens.inkMuted} size={11} numberOfLines={1} style={{ flex: 1 }}>
            {ACCOUNT_TYPE_LABEL[account.type]}
          </CardText>
          {limit !== null && spent > limit ? <OverChip label="Over limit" tokens={tokens} /> : null}
          <CardText color={tokens.inkMuted} font="mono" size={11}>
            {cardReference(account.id)}
          </CardText>
        </View>
      </View>

      {limit !== null ? (
        <View className="mt-2">
          <ProgressBar progress={limit > 0 ? spent / limit : 0} color={tokens.fill} trackColor={tokens.track} />
        </View>
      ) : null}
    </DebitCard>
  );
}

type StreamCardProps = {
  stream: Stream;
  accountName: string;
  status: StreamStatus;
  progress: StreamProgress;
  now: Date;
  onReceive: () => void;
  /** A recurring stream already paid this month, paid again. */
  onReceiveAgain: () => void;
};

/**
 *   [chip] Stream name                   ₹5,000
 *   (→ SBI)                          [Received]
 *   ₹1,200 of ₹5,000 spent            •••• 0001
 *   7 Dec  ━━━━━━────────────────────  5 Jan
 */
export function StreamCard({ stream, accountName, status, progress, now, onReceive, onReceiveAgain }: StreamCardProps) {
  const face = getCardFace(resolveCardColor('stream', stream), resolveCardFinish(stream.cardFinish));
  const { tokens } = face;
  const { spent, total, fraction, over, receivedAt, endDate } = progress;
  return (
    <DebitCard face={face} height={STREAM_CARD_HEIGHT}>
      <View style={{ height: 30 }} className="flex-row items-center gap-3">
        <CardEmblem tokens={tokens} />
        <CardText color={tokens.ink} font="semibold" size={16} numberOfLines={1} style={{ flex: 1 }}>
          {stream.name}
        </CardText>
        <CardAmount paise={total} tokens={tokens} size={22} />
      </View>

      <View style={{ height: 30 }} className="mt-1.5 flex-row items-center justify-between gap-3">
        <View style={{ backgroundColor: tokens.pillSoft }} className="h-6 flex-shrink justify-center rounded-full px-2.5">
          <CardText color={tokens.ink} size={12} numberOfLines={1}>
            → {accountName}
          </CardText>
        </View>
        {status === 'due' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Mark ${stream.name} received`}
            hitSlop={8}
            onPress={() => {
              triggerHaptic('medium');
              onReceive();
            }}
            style={{ backgroundColor: tokens.pillBg }}
            className="h-[30px] flex-row items-center gap-1.5 rounded-full px-3.5 active:opacity-70">
            <MaterialCommunityIcons name="check" size={14} color={tokens.pillInk} />
            <CardText color={tokens.pillInk} font="semibold" size={12}>
              Received
            </CardText>
          </Pressable>
        ) : status === 'received' ? (
          <Pressable accessibilityRole="button" onPress={onReceiveAgain} hitSlop={8} className="active:opacity-60">
            <CardText color={tokens.ink} font="semibold" size={12} style={{ textDecorationLine: 'underline' }}>
              Paid again?
            </CardText>
          </Pressable>
        ) : (
          <View className="flex-row items-center gap-1">
            <MaterialCommunityIcons name="check-circle" size={16} color={tokens.ink} />
            <CardText color={tokens.ink} font="semibold" size={12}>
              Received
            </CardText>
          </View>
        )}
      </View>

      <View className="mt-2 flex-row items-center gap-2">
        <CardText color={tokens.ink} size={13} numberOfLines={1} style={{ flexShrink: 1 }}>
          {formatINR(spent)} of {formatINR(total)} spent
        </CardText>
        {over ? <OverChip label="Over" tokens={tokens} /> : null}
        <View className="flex-1" />
        <CardText color={tokens.inkMuted} font="mono" size={11}>
          {cardReference(stream.id)}
        </CardText>
      </View>

      <View className="mt-2 flex-row items-center gap-2.5">
        <CardText color={tokens.inkMuted} font="mono" size={11}>
          {receivedAt !== null ? formatShortDate(new Date(receivedAt), now) : 'Not yet'}
        </CardText>
        <View className="flex-1">
          <ProgressBar progress={fraction} color={tokens.fill} trackColor={tokens.track} />
        </View>
        <CardText color={tokens.inkMuted} font="mono" size={11}>
          {endDate ? formatShortDate(endDate, now) : '—'}
        </CardText>
      </View>
    </DebitCard>
  );
}
