# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

LedgerPulse serves four primary user profiles managing personal or small-scale finances in one workspace:

- **Individual everyday budgeters** tracking personal expenses, recurring bills, and savings goals against daily and monthly targets.
- **Freelancers and solo contractors** separating personal from tagged work/project expenses and keeping attached receipt archives for record-keeping.
- **Households or couples** tracking shared monthly spending inside a single budget ledger (currently single-browser state; multi-user sync is undecided).
- **Power users** importing bank CSV exports, restoring JSON backups, and analyzing multi-month spending trends, forecasts, and category performance.

## Product Purpose

LedgerPulse makes everyday budgeting, expense capture, recurring bill tracking, savings goal progress, and financial forecasting fast and legible without forcing users through complex accounting software or mandatory bank integrations. Success means a user can log a purchase in seconds, see immediately whether they are ahead of or behind their daily and monthly targets, archive proof-of-purchase receipts, and adjust spending caps toward concrete savings goals.

## Positioning

LedgerPulse combines four capabilities that rarely coexist cleanly in a single browser-based tracker:

1. **Local-first privacy with optional Gemini AI**: Expense records live in browser `localStorage` with no mandatory account or bank sync, while server-side Gemini endpoints (`/api/analyze-insights`, `/api/budget-assistant`, `/api/scan-receipt`) add AI financial diagnostics, goal-aligned budget cap recommendations, and vision receipt parsing when `GEMINI_API_KEY` is configured.
2. **Frictionless daily pacing**: One-tap frequent expense presets, keyboard-first navigation and actions, and live daily/monthly target gauges keep logging overhead minimal.
3. **Predictive forecasting & goal alignment**: Run-rate end-of-month projections (blended pace, velocity, weekday vs. weekend cadence), 30-day comparative analytics, spending heatmaps, and tag-linked savings goal progress connect day-to-day spending directly to long-term targets.
4. **Portable record ownership**: Bank CSV import, full JSON backup/restore, configurable PDF spending statements (weekly, monthly, yearly, custom), CSV export, and base64 receipt image storage stored directly on each expense object.

## Operating Context

- **Core workflows & views**:
  - `Daily Spend`: Daily target pacing, calendar navigation, one-tap frequent presets, daily expense list, and receipt preview modal.
  - `Monthly Tracking`: Monthly budget ceiling, burn-down pacing, run-rate projection, category breakdown, and monthly PDF export.
  - `Expense Ledger`: Searchable, filterable transaction ledger (merchant, category, payment method, tag, recurrence, date range), CSV import/export, and PDF export.
  - `Recurring Schedules`: Automated daily, weekly, and monthly recurring rules that generate ledger entries.
  - `Savings Goals`: Goal targets, milestones, category/tag-linked progress, and allocation controls.
  - `AI Insights`: End-of-month financial forecast scenarios, 30-day comparative velocity charts, tag distribution analytics, and Gemini-powered diagnostics.
- **Cross-view tools**: Global search (`/` or `Ctrl+K`), Expense Modal (with camera/upload/text receipt capture and optional Gemini Vision OCR), Budget Modal (monthly caps, category caps, savings goals, AI Budgeting Assistant), PDF Export Modal, Data Import Modal (CSV/JSON), Keyboard Shortcuts Modal (`?`), and Receipt Preview Modal.
- **Environment**: Desktop and mobile web browsers; Express server (`tsx server.ts`) serves both the Vite app and the `/api/*` Gemini endpoints on port `3000`.

## Capabilities and Constraints

- **Confirmed data domains**:
  - 11 expense categories: `Housing`, `Groceries`, `Dining & Drinks`, `Transportation`, `Utilities`, `Shopping`, `Entertainment`, `Health & Fitness`, `Travel`, `Subscriptions`, `Miscellaneous`.
  - 5 payment methods: `Credit Card`, `Debit Card`, `Cash`, `Bank Transfer`, `Digital Wallet`.
  - 7 supported currencies: `USD`, `EUR`, `GBP`, `JPY`, `INR`, `CAD`, `AUD`.
- **Must preserve**:
  - Multi-currency support (`USD`, `EUR`, `GBP`, `JPY`, `INR`, `CAD`, `AUD`).
  - CSV import/export, JSON backup/restore, configurable PDF statement exports, and base64 physical receipt image storage attached to expense objects.
  - Keyboard shortcuts (`N`, `/`, `Ctrl+K`, `B`, `E`, `T`, `1`–`6`, `[`, `?`), dark/light theme parity, and responsive desktop + mobile layouts.
  - Accessibility targeting WCAG AA contrast across all views and modals.
- **Current technical constraints & notes**:
  - `localStorage` persistence means large quantities of high-resolution receipt images must remain compressed to avoid exhausting browser storage quotas.
  - Gemini endpoints require `GEMINI_API_KEY` on the server; client-side simulation/fallback paths exist for receipt scanning when the API is unavailable.
  - Receipt image preview (`ReceiptPreviewModal`) is currently mounted in `DailyTracker` and `ExpenseModal`, not yet in `ExpenseList`.
- **Undecided / open questions**:
  - Whether multi-user accounts, authentication, or cloud sync will be added in the future (especially for household/couple sharing).
  - Whether an offline-first or server-persisted database will replace `localStorage` as usage grows.
  - Formal legal/privacy policy copy and production hosting target are not yet defined.

## Brand Commitments

- **Product name**: `LedgerPulse` / `LedgerPulse Expense Tracker`.
- **Voice & terminology**: Direct, practical, number-grounded personal finance language (no jargon or speculative financial advice claims).
- **Consistent domain terms**: `Daily Spend`, `Monthly Tracking`, `Expense Ledger`, `Recurring Schedules`, `Savings Goals`, `AI Insights`, `Targets`, `Export PDF`, `Export CSV`, `Backup JSON`.

## Evidence on Hand

- **Seed & demo data**: `src/data/sampleExpenses.ts` contains realistic multi-month sample transactions, default category budgets, savings goals, and generated receipt images.
- **Working application code**: All six views, modals, utilities (`src/utils/formatters.ts`, `src/utils/importer.ts`, `src/utils/pdfGenerator.ts`, `src/utils/receiptGenerator.ts`, `src/utils/recurring.ts`, `src/utils/storage.ts`, `src/utils/autoTagger.ts`), and server endpoints (`server.ts`) exist in-repo.
- **Documentation**: `README.md` and `metadata.json`.
- **Absences not to fabricate**: No real customer testimonials, external user metrics, press mentions, pricing tiers, SOC 2 / bank-grade security certifications, or live bank-sync integrations exist.

## Product Principles

1. **Speed before ceremony**: Logging a coffee, scanning a receipt, or checking remaining daily budget should take a tap, photo, or keystroke—never a multi-page wizard.
2. **Every number connects to a decision**: Transactions, tags, categories, recurring rules, and projections feed directly into budget caps and savings goal progress.
3. **User owns the ledger**: Data stays readable, searchable, importable, exportable (CSV, JSON, PDF), and backed by attached receipts without vendor lock-in.
4. **Equal polish across environments**: Light and dark themes, desktop and mobile screens, mouse and keyboard workflows are first-class peers.
5. **AI augments, never gates**: Gemini analysis, budget coaching, and vision OCR accelerate workflows when configured, without turning core tracking into a black box.

## Accessibility & Inclusion

- **Target standard**: WCAG AA contrast across all views, charts, controls, and modals in both dark and light modes.
- **Keyboard & focus**: Full keyboard shortcut coverage across navigation, quick actions, global search, modal dismissal, and theme switching; interactive controls must stay reachable and clearly focused.
- **Responsive touch parity**: Usable on both desktop monitors and mobile viewports with clean single-line controls and accessible labels (`aria-label`, `title`, dialog roles).
