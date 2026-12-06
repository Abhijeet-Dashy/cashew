import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';

export default function InsightsScreen() {
  return (
    <Screen title="Insights" subtitle="How this month is going">
      <EmptyState
        glyph="◔"
        title="Not enough to show yet"
        message="Once you've logged a few expenses, trends and budget alerts will show up here."
      />
    </Screen>
  );
}
