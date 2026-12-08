import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { EdgeScrims } from '@/components/edge-scrims';
import { PersonAvatar } from '@/components/person-avatar';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';
import { formatINR } from '@/lib/money';
import { usePeopleSummary, type PersonSummary } from '@/store/people';

/** Everything shown here derives from net = Σ lent.remaining − Σ borrowed.remaining. */
function describe(b: PersonSummary['balance']): { label: string; amount: number; tone: 'inflow' | 'outflow' | 'neutral' } {
  if (b.net > 0) return { label: 'Owes you', amount: b.net, tone: 'inflow' };
  if (b.net < 0) return { label: 'You owe', amount: -b.net, tone: 'outflow' };
  return { label: 'Settled up', amount: 0, tone: 'neutral' };
}

function PersonRow({ summary }: { summary: PersonSummary }) {
  const d = describe(summary.balance);
  const { person, balance } = summary;
  const even = balance.net === 0;
  const hasOpen = balance.owesYou > 0 || balance.youOwe > 0; // opposing entries not yet cleared
  return (
    <View className={`flex-row items-center gap-3 py-3 ${even && !hasOpen ? 'opacity-60' : ''}`}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(person.id) } })}
        className="flex-1 flex-row items-center gap-3 active:opacity-60">
        <PersonAvatar name={person.name} id={person.id} />
        <View className="flex-1">
          <AppText className="font-semibold" numberOfLines={1}>
            {person.name}
          </AppText>
          <AppText variant="caption">{d.label}</AppText>
        </View>
        <Amount paise={d.amount} tone={d.tone} className="font-semibold" />
      </Pressable>
      {hasOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={even ? `Clear evened-out entries with ${person.name}` : `Settle net balance with ${person.name}`}
          onPress={() => router.push({ pathname: '/settle', params: { personId: String(person.id) } })}
          className="h-9 items-center justify-center rounded-full bg-surfaceInverse px-4 active:opacity-70">
          <AppText className="font-semibold text-textOnInverse text-xs">{even ? 'Clear' : `Settle ${formatINR(d.amount)}`}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function PeopleScreen() {
  const { list, owedToYou, youOwe } = usePeopleSummary();
  // A person whose entries cancel exactly (net 0) is settled up, but keeps a "Clear" action
  // until those entries are actually offset in the ledger.
  const open = list.filter((s) => s.balance.net !== 0);
  const settled = list.filter((s) => s.entryCount > 0 && s.balance.net === 0);
  const hasAnyHistory = list.some((s) => s.entryCount > 0);

  return (
    <View className="flex-1 bg-canvas">
    <Screen title="People" subtitle="Who owes you, and who you owe">
      {hasAnyHistory ? (
        <>
          <View className="mb-8 flex-row gap-3">
            <Card className="flex-1">
              <AppText variant="label" className="mb-2">
                Owed to you
              </AppText>
              <Amount paise={owedToYou} variant="title" tone={owedToYou > 0 ? 'inflow' : 'neutral'} />
            </Card>
            <Card className="flex-1">
              <AppText variant="label" className="mb-2">
                You owe
              </AppText>
              <Amount paise={youOwe} variant="title" tone={youOwe > 0 ? 'outflow' : 'neutral'} />
            </Card>
          </View>

          {open.length > 0 ? (
            <View className="mb-6">
              {open.map((s) => (
                <PersonRow key={s.person.id} summary={s} />
              ))}
            </View>
          ) : (
            <AppText variant="caption" className="mb-6 text-center">
              Everyone’s settled up.
            </AppText>
          )}

          {settled.length > 0 ? (
            <>
              <AppText variant="label" className="mb-1">
                Settled
              </AppText>
              {settled.map((s) => (
                <PersonRow key={s.person.id} summary={s} />
              ))}
            </>
          ) : null}
        </>
      ) : (
        <EmptyState
          glyph="＋"
          title="All square"
          message="When you split a bill or a friend covers your share, you’ll see who owes what here. Start from + and choose “Split, lent or borrowed”."
        />
      )}
    </Screen>

    {/* content dissolves into the canvas above the floating dock; no top fade, it would dim the title */}
    <EdgeScrims top={false} />
    </View>
  );
}
