import { ScrollView, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Amount } from '@/components/ui/amount';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Screen } from '@/components/ui/screen';
import { bucketRemaining } from '@/lib/accounting';
import { useBudgetStore } from '@/store/budget-store';

export default function HomeScreen() {
  const accounts = useBudgetStore((s) => s.accounts);
  const buckets = useBudgetStore((s) => s.buckets);
  const total = accounts.reduce((sum, a) => sum + a.balance, 0);

  return (
    <Screen>
      <AppText variant="label" className="mb-2">
        Total in your accounts
      </AppText>
      <Amount paise={total} variant="hero" className="mb-8" />

      <AppText variant="label" className="mb-3">
        Accounts
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5 mb-8" contentContainerClassName="gap-3 px-5">
        {accounts.map((a) => (
          <Card key={a.id} className="w-44">
            <AppText variant="caption" className="mb-3 capitalize">
              {a.name}
            </AppText>
            <Amount paise={a.balance} variant="title" />
          </Card>
        ))}
      </ScrollView>

      {buckets.length > 0 ? (
        <>
          <AppText variant="label" className="mb-3">
            Buckets
          </AppText>
          <View className="mb-8 gap-3">
            {buckets.map((b) => {
              const left = bucketRemaining(b);
              const usedFraction = b.monthlyLimit > 0 ? b.currentSpent / b.monthlyLimit : 0;
              return (
                <Card key={b.id}>
                  <View className="mb-3 flex-row items-center justify-between">
                    <AppText>{b.name}</AppText>
                    <AppText variant="caption">
                      Left in {b.name}:{' '}
                      <Amount paise={left} variant="caption" className="text-ink" />
                    </AppText>
                  </View>
                  <ProgressBar progress={usedFraction} color={b.color} />
                </Card>
              );
            })}
          </View>
        </>
      ) : null}

      <AppText variant="label" className="mb-1">
        Recent
      </AppText>
      <EmptyState
        glyph="₹"
        title="No spends yet"
        message="Your first expense will show up here, along with how it changed your balance and budget."
      />
    </Screen>
  );
}
