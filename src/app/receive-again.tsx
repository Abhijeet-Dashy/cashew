import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';

import { KeyboardSafeModal } from '@/components/KeyboardSafeModal';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { markReceived } from '@/lib/mark-received';
import { useBudgetStore } from '@/store/budget-store';

/** "Paid again?" as a route, so the dialog sits above the tab dock. */
export default function ReceiveAgainRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const stream = useBudgetStore((s) => s.streams.find((x) => String(x.id) === id));
  const [visible, setVisible] = useState(true);
  // A second tap while the dialog is leaving must never credit the money twice.
  const confirmed = useRef(false);

  const close = () => setVisible(false);
  const confirm = () => {
    if (!stream || confirmed.current) return;
    confirmed.current = true;
    close();
    markReceived(stream.id);
  };

  return (
    <KeyboardSafeModal
      visible={visible}
      onClose={close}
      onHidden={() => {
        if (router.canGoBack()) router.back();
      }}>
      <AppText variant="title" className="mb-1">
        Paid again?
      </AppText>
      <AppText variant="caption" className="mb-5">
        {stream ? `Add another ${stream.name} payment to your account? It was already received this month.` : 'That stream is gone.'}
      </AppText>
      <Button label="Yes, add it" onPress={confirm} disabled={!stream} />
      <Button label="Cancel" variant="ghost" onPress={close} className="mt-3" />
    </KeyboardSafeModal>
  );
}
