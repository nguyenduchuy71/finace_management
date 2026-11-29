# FinanceManager

A personal finance dashboard for managing bank accounts and credit card transactions in one unified interface. Built with React, TypeScript, and Vite.

## Features

- View and manage multiple bank accounts and credit cards
- Filter transactions by date range, category, type, and keyword search
- Dashboard with income/expense stats and month-over-month comparison
- Category-based budget tracking with alerts
- Billing cycle grouping for credit card transactions
- CSV export
- Nightly AI classifier for the unparsed-message inbox (opt-in, self-hosted open model — see [AI Agent](#ai-agent-nightly-inbox-classifier))
- Light/dark theme

## Tech Stack

- **React 19** + **TypeScript 5** + **Vite 7**
- **TanStack React Query 5** — data fetching & caching
- **Zustand 5** — state management
- **Zod 4** — schema validation
- **Tailwind CSS 4** + **shadcn/ui** — styling
- **Recharts** — charts
- **MSW 2** — mock API for development
- **Vitest** — unit testing

## AI Agent (nightly inbox classifier)

Bank notifications that no regex parser recognises land in the **unparsed inbox** (`unparsed_messages`, reason
`no_match` / `invalid_parse` / `invalid_payload`). Every night at **00:00 ICT** an AI agent classifies them for users who
opted in. It runs an open model (**Qwen3-4B-Instruct-2507 Q4_K_M**, Apache-2.0) on **llama.cpp** inside a GitHub Actions
runner of a separate **private** repo. No third-party AI provider is involved and message content never leaves that runner.

### Flow

```mermaid
sequenceDiagram
    autonumber
    participant GH as GitHub Actions (private repo, cron 0 17 * * * UTC)
    participant LLM as llama-server (127.0.0.1 on runner)
    participant EF as Edge Function ai-worker
    participant DB as Postgres (RPC, service_role)

    GH->>EF: POST claim (x-ai-worker-secret)
    EF->>DB: ai_claim_candidates (nightly caps, lease, attempts)
    DB-->>EF: job_id + raw messages
    EF-->>GH: job_id + masked_text only (masked server-side)
    loop each message
        GH->>LLM: prompt + masked_text
        LLM-->>GH: JSON verdict (kind, amount, date, refs)
    end
    GH->>EF: POST report (<= 20 verdicts per batch)
    EF->>EF: parse -> guards vs ORIGINAL text -> decide
    EF->>DB: ai_apply_result (mark / suggest / draft) or ai_resolve_unparsed (autowrite)
    GH->>EF: POST report final (counts only) -> job done
```

1. **Opt-in.** Off by default. Users enable it in Settings (`ai_classify_enabled`) and can separately allow auto-write.
2. **Claim (pull model).** The runner only holds the function URL and a shared secret, never the Supabase service key.
   `ai-worker` claims a batch under a lease, enforcing **200 messages/night in total** and **50 per user**, oldest first.
   Messages are masked server-side (balances, card/account numbers, names, phone numbers, OTPs) before they are sent.
3. **Classify.** The local model returns a structured verdict per message: `transaction`, `card_reminder`, `promo` or `unknown`.
4. **Report and decide.** `ai-worker` validates the verdict and runs code guards against the **original** text:

   | Guard | Check |
   |---|---|
   | `amount` | amount appears in the message with the right sign |
   | `date` | transaction date is close to the receive time |
   | `refs` | resolves to exactly one account/card and its last 4 digits appear in the text |
   | `promo` | regex classifier does not see an ad / statement reminder |
   | `user_autowrite_off` / `autowrite_disabled` | user flag / server flag `AI_AUTOWRITE_ENABLED` |

   | Verdict | Action |
   |---|---|
   | `unknown` | mark only, message stays in the inbox |
   | `promo` / `card_reminder` | update `suggested_kind` (AI never downgrades a regex `transaction` to promo) |
   | `transaction` | one-tap **draft** in the inbox, or **auto-write** only when every guard passes |

5. **Credits.** AI calls are free. A transaction costs 1 credit only when it is written (auto-write or the user confirming a draft),
   through the same atomic RPC as manual classification.
6. **Undo.** Every AI-written transaction shows an "AI" badge with an Undo button for **7 days**: the transaction is deleted, the
   message reopens and the credit is refunded exactly once. Deleting a card/account undoes its AI transactions in the window first.

### Rollout status

Auto-write is **off on the server** (`AI_AUTOWRITE_ENABLED=false`) and production currently runs in dry-run mode
(`AI_DRY_RUN=true`: only `ai_kind` is recorded, to validate the pipeline). Next step is suggestions and drafts only.
Auto-write is enabled only after precision ≥ 99% on labelled real messages and two clean weeks of measurement.

Details: [`docs/claude/ai-classifier.md`](docs/claude/ai-classifier.md) (architecture, schema, RPC, undo) and
[`docs/claude/ai-classifier-ops.md`](docs/claude/ai-classifier-ops.md) (rollout, monitoring, secret rotation).

## Getting Started

### Prerequisites

- Node.js 18+
- npm

### Installation

```bash
# Clone the repository
git clone https://github.com/nguyenduchuy71/finace_management.git
cd finace_management

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local
```

### Environment Variables

```bash
# .env.local
VITE_API_ENDPOINT=http://localhost:3000/api
VITE_ENABLE_MSW=true   # Uses mock API in development — no backend required
```

### Run Development Server

```bash
npm run dev
# App available at http://localhost:5173
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start development server with HMR |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run ESLint |
| `npm test` | Run tests in watch mode |
| `npm run test:ui` | Run tests with interactive UI |
| `npm run test:coverage` | Generate coverage report |

## Project Structure

```
src/
├── pages/          # Route-level page components
├── features/       # Feature modules (accounts, transactions, creditCards, dashboard, unparsed, settings, ...)
├── components/     # Reusable UI components
├── hooks/          # Custom React hooks
├── services/       # API client and service functions
├── stores/         # Zustand state stores
├── types/          # TypeScript interfaces and Zod schemas
├── utils/          # Utility functions (currency, dates, categories, CSV)
└── mocks/          # MSW mock handlers and fixtures
```

## Deployment

Configured for deployment on [Vercel](https://vercel.com). The `VITE_ENABLE_MSW` flag is automatically set to `false` in production.

```bash
npm run build   # Output: dist/
```
