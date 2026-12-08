/**
 * Export, backup, restore and reset — the device-facing side of "Data & Backup" in Settings
 * (file system, share sheet, confirmation dialogs). The data rules live in `services.ts` and
 * `backup.ts`; this just wires them to the phone.
 */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';

import { resetDefaultCategoriesSeed } from '@/db/seed';
import { readAllData, resetAllData, restoreBackup, rollCycles } from '@/db/services';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';

import { FinanceError } from './accounting';
import { buildBackup, parseBackup } from './backup';
import { ledgerCsv, transactionsCsv } from './export';
import { triggerHaptic } from './haptics';

/** "Travel › Train" for sub-categories, so a spreadsheet shows where each one sits. */
function withParentNames(cats: Record<string, unknown>[]): { id: number; name: string }[] {
  const byId = new Map(cats.map((c) => [c.id as number, c]));
  return cats.map((c) => {
    const parent = c.parentCategoryId == null ? undefined : byId.get(c.parentCategoryId as number);
    return { id: c.id as number, name: parent ? `${parent.name as string} › ${c.name as string}` : (c.name as string) };
  });
}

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

const CSV_UTI = 'public.comma-separated-values-text';

export async function exportTransactionsCsv(): Promise<void> {
  const d = readAllData();
  await shareFile(`transactions-${stamp()}.csv`, transactionsCsv(d.transactions as never, d.accounts as never, withParentNames(d.categories) as never), 'text/csv', CSV_UTI);
}

export async function exportLedgerCsv(): Promise<void> {
  const d = readAllData();
  await shareFile(
    `ledger-${stamp()}.csv`,
    ledgerCsv(d.ledgerEntries as never, d.settlements as never, d.people as never, d.accounts as never, withParentNames(d.categories) as never, d.transactions as never),
    'text/csv',
    CSV_UTI,
  );
}

/** Everything, including your settings, as one JSON file. */
export async function exportBackupJson(): Promise<void> {
  await shareFile(`budget-backup-${stamp()}.json`, JSON.stringify(buildBackup(readAllData()), null, 2), 'application/json', 'public.json');
}

/** Re-reads every store after the database was replaced. */
function reloadEverything() {
  rollCycles();
  useSettingsStore.getState().reload();
  useBudgetStore.getState().refresh();
}

/** Picks a backup, validates it BEFORE touching anything, confirms, then replaces all data. Returns a status line. */
export async function restoreFromFile(): Promise<string | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['*/*'] });
  if (picked.canceled) return null;
  const backup = parseBackup(await picked.result.text());
  const d = backup.data;
  const summary = `${d.accounts.length} accounts, ${d.categories.length} categories, ${d.transactions.length} transactions, ${d.people.length} people`;
  const when = backup.exportedAt ? new Date(backup.exportedAt).toLocaleDateString() : 'unknown date';

  const confirmed = await new Promise<boolean>((resolve) =>
    Alert.alert(
      'Replace everything?',
      `This backup (${when}) has ${summary}.\n\nYour current accounts, categories, transactions, splits and settings will be replaced. This can’t be undone — export a backup first if you’re unsure.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Restore', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
  if (!confirmed) return null;

  restoreBackup(d);
  reloadEverything();
  triggerHaptic('success');
  return `Restored ${summary}.`;
}

/** Wipes everything (the caller has already confirmed twice). The app returns to onboarding. */
export function resetEverything(): void {
  resetAllData();
  resetDefaultCategoriesSeed(); // so the default categories are offered again after the next setup
  reloadEverything();
}
