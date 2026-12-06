import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';

export default function PeopleScreen() {
  return (
    <Screen title="People" subtitle="Who owes you, and who you owe">
      <EmptyState
        glyph="＋"
        title="All square"
        message="When you split a bill or borrow from a friend, you'll see who owes what here."
      />
    </Screen>
  );
}
