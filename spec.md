# Role & Objective
Act as a Senior React Native & Mobile Systems Engineer. Build a fast, offline-first personal budget tracker mobile app in **React Native (Expo) + TypeScript** designed to eliminate daily expense-tracking friction, enforce mindful spending, and cleanly manage real bank/cash balances alongside virtual spending buckets and friend splits.

---

# Tech Stack & Engineering Guardrails
- **Framework:** React Native with Expo (Expo Router for file-based navigation) + TypeScript (strict mode).
- **Package Installation Rule:** Always use `npx expo install <package>` (never raw `npm install`) for native modules like `expo-sqlite`, `expo-haptics`, `react-native-reanimated`, `react-native-gesture-handler`, `expo-file-system`, and `expo-sharing` so versions stay compatible with Expo Go.
- **Local Database (Offline-First):** `expo-sqlite` with **Drizzle ORM** (for type-safe relational integrity, foreign keys, and transactional atomic updates).
- **State Management:** Zustand (synced with SQLite queries).
- **Styling:** NativeWind (Tailwind CSS) with a strict AMOLED minimalist dark theme.
- **Charts & Export:** `react-native-gifted-charts` (or `victory-native`), `expo-file-system` + `expo-sharing` for CSV/JSON export & backup.
- **Currency & Formatting:** Default to INR (`₹`) using Indian numbering format (`₹10,000`, `₹1,25,000`).

---

# Core Accounting Model (Strictly Enforce These Rules)
To prevent balance drift and double-counting, separate money into two distinct layers:

1. **Real Accounts (Where money actually lives)**
   - Examples: Bank/UPI, Cash, Savings.
   - Tracks actual live balances. Every rupee leaving or entering the user's possession updates a Real Account.

2. **Virtual Budgets / Buckets (What money is allocated for)**
   - Examples: Food (`₹5,000`), Travel (`₹2,000`), Misc (`₹3,000`).
   - Tracks spending limits per cycle (default: monthly, with optional custom reset date).
   - **Rule:** Spending deducts from *both* the chosen Real Account and the chosen Virtual Bucket.

3. **Transfers (Non-Expense Movements)**
   - **Account-to-Account** (e.g., ATM withdrawal: Bank → Cash) updates account balances only.
   - **Bucket-to-Bucket** (e.g., moving `₹500` limit from Travel → Food) updates bucket allocations only.
   - Transfers must **never** count toward total expenses or analytics charts.

4. **Split, Lent & Borrowed Accounting Logic (Cash-First Impact — Critical)**
   - **When User Pays for a Split (e.g., `₹2,000` via UPI for dinner: User's share `₹500`, Friend A `₹750`, Friend B `₹750`):**
     - **Real Account (UPI):** Deduct the **full `₹2,000`** immediately.
     - **Virtual Bucket (Food):** Deduct the **full `₹2,000`** immediately so the user feels the real cash impact and doesn't overspend while waiting to be repaid.
     - **Lent Ledger:** Create receivable entries of `+₹750` for Friend A and `+₹750` for Friend B, linked to the originating `bucket_id` (`Food`).
   - **When a Friend Repays (Full or Partial, e.g., Friend A pays back `₹300` of `₹750`):**
     - Update Friend A's remaining owed balance to `₹450`.
     - Credit `+₹300` to the user's selected **Real Account**.
     - Automatically credit `+₹300` back to the **originating Virtual Bucket** (reducing `current_spent` / restoring remaining limit), with an option in the settlement modal to redirect that credit to a different bucket if the user chooses.
   - **When User Borrows (Friend pays for the user's share, e.g., `₹400`):**
     - **Real Account:** No change yet (no cash has left the user's account).
     - **Virtual Bucket:** Deduct `₹400` immediately so the user's budget reflects the expense when it happens.
     - **Borrowed Ledger:** Create a payable entry of `₹400` under "You Owe [Person]".
     - **When User Repays Friend:** Deduct `₹400` from the selected **Real Account** and mark the ledger entry settled/reduced. **Do NOT deduct from the Virtual Bucket a second time.**

---

# Core Features & User Flows

### 1. Ultra-Fast 5-Second Expense Entry
- Persistent Floating Action Button (`+`) opening a bottom sheet immediately focused on a custom numeric keypad.
- **Smart Defaults:** Auto-select the last-used Real Account and default to current date/time (editable).
- **Minimal Required Fields:** Amount → Title/Note (what it was for) → Category/Bucket chips → Account pill → Save.
- Optional collapsible **"Split / Lent / Borrowed"** toggle right inside the entry sheet so regular spends stay 3 taps away.

### 2. Post-Transaction "Before → After" Mindful Snapshot
- Every transaction and settlement record in SQLite must persist snapshot fields:
  - `accountBalanceBefore`, `accountBalanceAfter`
  - `bucketRemainingBefore`, `bucketRemainingAfter`
- Immediately upon saving an expense (or receiving a repayment), display a crisp, non-blocking **Impact Toast / Summary Card** for 3–4 seconds (and persist it inside the Transaction Detail view):
  - Expense example: **UPI:** `₹12,400 → ₹10,400` | **Food Bucket:** `₹3,200 → ₹1,200 left`
  - Repayment example: **UPI:** `₹10,400 → ₹10,700` | **Food Bucket:** `₹1,200 → ₹1,500 left`

### 3. "Safe to Spend" Engine (Home Dashboard)
- Prominently display:
  - **Safe to Spend This Week** & **Daily Safe Limit** calculated from remaining unspent Virtual Bucket totals divided by days/weeks remaining in the current budget cycle.
  - Horizontal scrollable cards for **Real Accounts** (live balances) and **Virtual Buckets** (progress bars with remaining amounts).
  - Quick net summary pill: **Owed to You (`₹X`)** vs **You Owe (`₹Y`)**.

### 4. Splits, Lent & Borrowed Ledger (People Tab)
- **Split Calculator:** Support Equal splits and Custom/Unequal splits (by exact amount) across multiple people, with quick person chips that auto-save frequent names.
- **Person-Wise Ledger:** List every person with a net balance (Green = owes you, Red/Amber = you owe them).
- Tapping a person shows their itemized history of splits, lent amounts, borrowed amounts, and partial settlements.
- **One-Tap Settle / Partial Settle:** Enter full or partial repayment amount, pick the destination/source Real Account, confirm or change the bucket to credit back (pre-selected to the original bucket), and log the settlement atomically.

### 5. Monthly Insights & Burn-Rate Alerts
- **Burn-Rate Alerts:** Flag any bucket where `% spent` significantly outpaces `% of month elapsed` (e.g., "Food is 75% used with 16 days left").
- **Charts:** Monthly net spending trend (reflecting repayments credited back), Category/Bucket breakdown donut or bar chart, and Account cashflow summary (excluding internal transfers).

### 6. Data Export & Backup
- Export transactions and ledger history to **CSV** (spreadsheet-friendly).
- Full database **JSON Export & Import** so the user can back up and restore all accounts, buckets, transactions, and pending splits locally.

---

# UI/UX & Design System (Fold-Inspired Minimalist Dark Aesthetic)
Take direct visual and interaction inspiration from **Fold Money** (`money.fold.marble`)—specifically its calm, anxiety-free clarity, tactile micro-interactions, and generous whitespace—adapted onto a **True AMOLED Dark** palette:

- **Surface & Depth Hierarchy:**
  - Base Canvas: True AMOLED Black (`#050505`).
  - Elevated Cards & Sheets: Soft charcoal (`#111111` and `#161616`) with generous corner radii (`20px–24px`), whisper-thin `1px` borders (`#222222`), and zero heavy drop shadows.
  - Keep layouts airy with generous padding and breathing room; never crowd screens like a traditional banking app.
- **Color Palette (Calm, Muted Pastels on Dark):**
  - Primary Text: Crisp off-white (`#F5F5F5`) for numbers/titles; cool muted gray (`#8A8A8E`) for metadata and timestamps.
  - Category / Bucket Chips & Icons: Soft, desaturated pastel tints at low opacity (e.g., soft sage, muted lavender, warm sand, dusty blue) paired with clean minimalist vector icons or rounded icon badges—avoid harsh neon colors.
  - Semantic Signals (strictly reserved for financial meaning): Muted emerald (`#10B981`) for inflows / owed-to-you, soft coral red (`#EF4444`) for outflows / you-owe, warm amber (`#F59E0B`) for burn-rate alerts.
- **Typography & Hierarchy:**
  - Clean geometric sans-serif (e.g., Inter / Plus Jakarta Sans) with `fontVariant: ['tabular-nums']` on every rupee amount so digits align cleanly.
  - Strong typographic contrast: oversized, bold hero numbers for **Safe to Spend** and account totals, paired with small, uppercase-tracked or understated muted labels (`12px–13px`).
  - Human, jargon-free copy everywhere (e.g., "Left in Food", "Safe this week", "Owes you", "You owe").
- **Tactile "Buttery" Motion & Micro-Interactions:**
  - Use `react-native-reanimated` + `react-native-gesture-handler` for fluid spring-physics bottom sheets (Quick Add, Split Calculator, Settlement Sheet) and smooth pill/tab transitions.
  - Pair key actions (custom numpad taps, saving an expense, settling a split, switching buckets) with subtle `expo-haptics` feedback.
  - **Transaction Rows:** Clean, scannable Fold-style list items—rounded icon badge on the left, title + subtle bucket/account pill below, right-aligned tabular amount, and a subtle secondary `before → after` delta indicator in the detail sheet.
  - **Navigation:** Minimal floating/clean bottom tab bar (Home, Activity, People, Insights) + a tactile quick-add trigger.

---

# Database Schema Requirements
Design normalized SQLite tables via Drizzle ORM with atomic transactions (`db.transaction`) for all financial writes:
- `accounts` (id, name, type, balance, icon, created_at)
- `buckets` (id, name, monthly_limit, current_spent, reset_day, color, icon)
- `people` (id, name, note)
- `transactions` (id, type: `expense | income | transfer | settlement`, amount, user_share_amount, title, account_id, to_account_id, bucket_id, to_bucket_id, account_balance_before, account_balance_after, bucket_remaining_before, bucket_remaining_after, timestamp, is_split)
- `ledger_entries` (id, transaction_id, person_id, origin_bucket_id, direction: `lent | borrowed`, original_amount, remaining_amount, status: `pending | partial | settled`, created_at)
- `settlements` (id, ledger_entry_id, person_id, amount, account_id, bucket_id, account_balance_before, account_balance_after, bucket_remaining_before, bucket_remaining_after, timestamp)

---

# Execution Plan (Build in Phases)
Do not dump everything in one unverified pass. Implement and verify sequentially:
1. **Phase 1 (Foundation):** Expo + TypeScript + NativeWind setup, Fold-inspired AMOLED theme tokens, Drizzle SQLite schema, atomic transaction helpers, and empty/onboarding states.
2. **Phase 2 (Core Tracking):** Real Accounts, Virtual Buckets, Transfers, 5-Second Quick Add sheet, and the **Before → After Snapshot** toast + history view.
3. **Phase 3 (Splits & Ledger):** Equal/Unequal split modal, Cash-First Lent/Borrowed accounting logic, People Ledger tab, and Partial/Full Settlement flow with automatic bucket credit-back.
4. **Phase 4 (Intelligence & Portability):** Safe-to-Spend weekly/daily calculator, Burn-Rate alerts, Monthly Insights charts, and CSV/JSON Export & Restore.

Before writing code, briefly confirm the folder structure and Drizzle schema, then begin Phase 1.

# Mandatory Rule: Automated Math Verification for All Financial Logic

From this point forward, **every** feature or bug fix that touches balances, budgets, splits, settlements, transfers, Safe-to-Spend, burn-rate alerts, or analytics totals is **not complete** until you write and run automated mathematical test cases proving the numbers are exact.

### 1. Keep Financial Math Testable
- Isolate core calculation and state-transition logic into pure TypeScript functions (e.g., `src/core/accounting.ts`, `src/core/analytics.ts`) separate from React UI components so tests run in milliseconds via Node/Vitest/Jest without needing a simulator.

### 2. Required Test Matrix (Write These Automatically for Each Feature)
For every calculation feature you build or modify, add a dedicated test file (`*.test.ts`) that asserts **exact** starting, intermediate, and ending states across:
- **Happy Path:** Standard single-step calculation.
- **Multi-Step Sequences:** Chained operations (e.g., Expense → Partial Repayment → Cross-Offset Borrow → Final Settlement) verifying cumulative state, not just isolated steps.
- **Conservation & Non-Double-Counting Invariants:**
  - `Real Account` delta matches actual cash in/out.
  - `Virtual Bucket` delta reflects true net spend (never double-deducted on borrowed repayment; properly credited back on lent repayment/offset).
  - Transfers change *only* the two involved accounts or two involved buckets, with `0` impact on total expenses or analytics.
  - `Before → After` snapshots match the exact pre- and post-mutation values.
- **Edge Cases & Guardrails:**
  - Odd/repeating division (e.g., `₹100` split 3 ways: `33.33 + 33.33 + 33.34 = 100.00` with zero penny drift).
  - Partial amounts, overpayments (must reject), `₹0` or negative inputs (must reject).
  - Boundary dates (Day 1 of month, last day of month, 0 days left) for Safe-to-Spend and Burn-Rate calculations.

### 3. Definition of Done (No Exceptions)
Before reporting a task or phase as complete:
1. Run the test suite (e.g., `npx vitest run` or `npm test`) and `npx tsc --noEmit`.
2. If a test fails, fix the logic—**never** weaken the assertion to match buggy math.
3. Include a brief summary in your response listing the exact scenarios tested and confirming all tests passed.