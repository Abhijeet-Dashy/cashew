import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Colors } from '@/constants/theme';
import { readAllData, restoreBackup, rollBucketCycles } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import { buildBackup, parseBackup } from '@/lib/backup';
import { ledgerCsv, transactionsCsv } from '@/lib/export';
import { useBudgetStore } from '@/store/budget-store';

type Status = { kind: 'ok' | 'error'; text: string } | null;

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Writes a file to the cache and opens the system share sheet. */
async function shareFile(name: string, content: string, mimeType: string, uti: string) {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  await file.write(content);
  if (!(await Sharing.isAvailableAsync())) throw new FinanceError('Sharing isn’t available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType, UTI: uti, dialogTitle: name });
}

function ActionRow({ icon, title, hint, onPress, busy }: { icon: keyof typeof Ionicons.glyphMap; title: string; hint: string; onPress: () => void; busy: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      className={`flex-row items-center gap-4 py-3.5 active:opacity-60 ${busy ? 'opacity-40' : ''}`}>
      <View className="h-10 w-10 items-center justify-center rounded-full border border-border bg-elevated">
        <Ionicons name={icon} size={18} color={Colors.ink} />
      </View>
      <View className="flex-1">
        <AppText className="font-semibold">{title}</AppText>
        <AppText variant="caption">{hint}</AppText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={Colors.muted} />
    </Pressable>
  );
}

export default function BackupScreen() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const run = async (task: () => Promise<string | null>) => {
    setBusy(true);
    setStatus(null);
    try {
      const done = await task();
      if (done) setStatus({ kind: 'ok', text: done });
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setStatus({ kind: 'error', text: e instanceof FinanceError ? e.message : 'Something went wrong. Nothing was changed.' });
    } finally {
      setBusy(false);
    }
  };

  const exportTransactions = () =>
    run(async () => {
      const d = readAllData();
      await shareFile(`transactions-${stamp()}.csv`, transactionsCsv(d.transactions as never, d.accounts as never, d.buckets as never), 'text/csv', 'public.comma-separated-values-text');
      return null;
    });

  const exportLedger = () =>
    run(async () => {
      const d = readAllData();
      await shareFile(
        `ledger-${stamp()}.csv`,
        ledgerCsv(d.ledgerEntries as never, d.settlements as never, d.people as never, d.accounts as never, d.buckets as never, d.transactions as never),
        'text/csv',
        'public.comma-separated-values-text',
      );
      return null;
    });

  const exportBackup = () =>
    run(async () => {
      await shareFile(`budget-backup-${stamp()}.json`, JSON.stringify(buildBackup(readAllData()), null, 2), 'application/json', 'public.json');
      return null;
    });

  const restore = () =>
    run(async () => {
      const picked = await File.pickFileAsync({ mimeTypes: ['*/*'] });
      if (picked.canceled) return null;
      // Validate everything BEFORE touching the current data.
      const backup = parseBackup(await picked.result.text());
      const d = backup.data;
      const summary = `${d.accounts.length} accounts, ${d.buckets.length} buckets, ${d.transactions.length} transactions, ${d.people.length} people`;
      const when = backup.exportedAt ? new Date(backup.exportedAt).toLocaleDateString() : 'unknown date';

      const confirmed = await new Promise<boolean>((resolve) =>
        Alert.alert(
          'Replace everything?',
          `This backup (${when}) has ${summary}.\n\nYour current accounts, buckets, transactions and splits will be replaced. This can’t be undone — export a backup first if you’re unsure.`,
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Restore', style: 'destructive', onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      );
      if (!confirmed) return null;

      restoreBackup(d);
      rollBucketCycles();
      useBudgetStore.getState().refresh();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return `Restored ${summary}.`;
    });

  return (
    <Screen>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        hitSlop={12}
        className="mb-4 h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
        <Ionicons name="chevron-back" size={20} color={Colors.ink} />
      </Pressable>
      <View className="mb-6">
        <AppText variant="title" className="text-3xl">
          Export & backup
        </AppText>
        <AppText variant="caption" className="mt-1">
          Your data stays on this phone unless you share it.
        </AppText>
      </View>

      <AppText variant="label" className="mb-1">
        Spreadsheets
      </AppText>
      <Card className="mb-6 py-1">
        <ActionRow icon="receipt-outline" title="Transactions (CSV)" hint="Every expense, income, transfer and settlement" onPress={exportTransactions} busy={busy} />
        <View className="h-px bg-border" />
        <ActionRow icon="people-outline" title="Ledger (CSV)" hint="Splits, lent and borrowed, with every payment" onPress={exportLedger} busy={busy} />
      </Card>

      <AppText variant="label" className="mb-1">
        Full backup
      </AppText>
      <Card className="mb-6 py-1">
        <ActionRow icon="cloud-upload-outline" title="Back up everything (JSON)" hint="Accounts, buckets, history and pending splits" onPress={exportBackup} busy={busy} />
        <View className="h-px bg-border" />
        <ActionRow icon="cloud-download-outline" title="Restore from a backup" hint="Replaces everything on this phone" onPress={restore} busy={busy} />
      </Card>

      {status ? (
        <AppText variant="caption" className={`text-center ${status.kind === 'error' ? 'text-outflow' : 'text-inflow'}`}>
          {status.text}
        </AppText>
      ) : null}
    </Screen>
  );
}
