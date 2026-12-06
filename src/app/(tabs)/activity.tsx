import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';

export default function ActivityScreen() {
  return (
    <Screen title="Activity" subtitle="Everything you've spent, received and moved">
      <EmptyState
        glyph="↕"
        title="Nothing here yet"
        message="Expenses, income and transfers will appear in this list, newest first."
      />
    </Screen>
  );
}
