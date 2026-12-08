import { Alert } from 'react-native';

import { receiveStream } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import { triggerHaptic } from '@/lib/haptics';
import { useBudgetStore } from '@/store/budget-store';

/** Records a stream's payment, then shows what it did. Used by the card and by "Paid again?". */
export function markReceived(streamId: number): void {
  try {
    const tx = receiveStream(streamId);
    triggerHaptic('success');
    const { refresh, showImpact } = useBudgetStore.getState();
    refresh();
    showImpact(tx.id);
  } catch (e) {
    triggerHaptic('error');
    Alert.alert('Couldn’t mark that received', e instanceof FinanceError ? e.message : 'Please try again.');
  }
}
