import { useMemo } from 'react';

import type { Person } from '@/db/schema';
import { personBalances, totals, type PersonBalance } from '@/lib/ledger';

import { useBudgetStore } from './budget-store';

export type PersonSummary = {
  person: Person;
  balance: PersonBalance;
  /** How many ledger entries involve them — drives "frequent friends first" ordering. */
  entryCount: number;
};

const ZERO: PersonBalance = { owesYou: 0, youOwe: 0, net: 0 };

/** Every saved person with their running balance, ordered by frequency then name. */
export function usePeopleSummary() {
  const people = useBudgetStore((s) => s.people);
  const ledger = useBudgetStore((s) => s.ledgerEntries);

  return useMemo(() => {
    const balances = personBalances(ledger);
    const counts = new Map<number, number>();
    for (const e of ledger) counts.set(e.personId, (counts.get(e.personId) ?? 0) + 1);

    const list: PersonSummary[] = people.map((person) => ({
      person,
      balance: balances.get(person.id) ?? ZERO,
      entryCount: counts.get(person.id) ?? 0,
    }));
    list.sort((a, b) => b.entryCount - a.entryCount || a.person.name.localeCompare(b.person.name));

    return { list, ...totals(balances.values()) };
  }, [people, ledger]);
}
