# Dividend Tracker — Live Stock Market & Dividend Analytics

A full-stack web application designed for tracking live stock market prices, upcoming dividend announcements, ex-dividend dates, and dividend income projections for the Indian stock market (NSE & BSE) with multi-exchange architecture.

---

## Workspace Structure

```
dividend-tracker/
├── package.json          # Root scripts orchestrator
├── client/               # React 19 + Vite 8 + Tailwind CSS + Lucide Icons + Recharts
└── server/               # Node 24 + Express 5 + Mongoose + JWT + Helmet + Rate Limit
```

---

## Getting Started

### 1. Prerequisites
- **Node.js**: v20+ (Verified on Node v24.18.1)
- **npm**: v10+ (Verified on npm 11.2.0)
- **MongoDB**: Local MongoDB or MongoDB Atlas connection string

### 2. Running Automated Tests
Run tests across both frontend and backend from the root directory:
```bash
npm run test
```

Or test each workspace individually:
```bash
npm run test:client
npm run test:server
```

### 3. Running Development Servers
Run the client:
```bash
npm run dev:client
```
*Frontend runs at `http://localhost:5173`*

Run the backend:
```bash
npm run dev:server
```
*Backend runs at `http://localhost:5000` (Healthcheck: `http://localhost:5000/api/health`)*

---

## Implementation Roadmap & Progress Status

### ✅ Phase 1: Architecture & Foundation (Completed & Verified)
- React 19 + Vite 8 frontend foundation with Tailwind CSS and Lucide icons.
- Node.js + Express 5 backend with Helmet security headers, CORS origin protection, Rate Limiting, and standardized JSON error handling.
- Seamless Dark/Light theme with persistence and system-preference auto-detection.
- Project structure, routing, and baseline test infrastructure.

### ✅ Phase 2: Public Financial Views & UX (Completed & Verified)
- Public financial dashboard with benchmark index tickers (NIFTY 50 and SENSEX) and live Indian market hours tracking.
- Upcoming dividends table with multi-criteria filtering (search, exchange, dividend type, month, year, status).
- Interactive dividend calendar with monthly navigation and day detail modal.
- Stock market explorer and detailed stock pages with financial multiples and price charts.
- Dividend profit and portfolio income calculator.
- Transparent demonstration data disclosures (`isDemo: true`, `DEMO DATA` labels).

### ✅ Phase 3: MongoDB Integration, Models & Public REST APIs (Completed & Verified)
- MongoDB integration with connection pooling, masked logging, and offline resilience.
- 6 Mongoose models: `User`, `Stock`, `Dividend`, `Portfolio`, `MarketPrice`, and `DataSyncLog`.
- Centralized visibility protection (`dividendService.publicQuery`) strictly preventing drafts from leaking.
- Public REST APIs: `/api/health`, `/api/dividends`, `/api/stocks`, `/api/market`, `/api/dashboard/stats`.
- Disconnected-state resilience (503 / cached handling without crashing).
- 44 automated tests across frontend and backend passing with 100% success rate.

### ✅ Phase 4: Administrator Authentication & Admin Dashboard (Completed & Verified)
- Backend auth controller with bcrypt password verification, signed JWT issuance, and rate-limited login.
- Authentication and RBAC middleware (`protect`, `adminOnly`) with token expiry handling.
- Password reset utility (`npm run admin:reset`) preventing hardcoded secrets and blocking public registration.
- Responsive admin console overview with live registry metrics (Total Filings, Published Live, Pending Drafts, Tracked Equities).
- Frontend `AuthContext` state management, protected routes, and responsive desktop/mobile layouts.
- 59 automated tests passing across 7 test suites.

### ✅ Phase 5: Administrator Dividend Management (CRUD & Publishing) (Completed & Verified)
- Protected administrator-only REST APIs: `GET /api/admin/dividends`, `GET /api/admin/dividends/:id`, `POST /api/admin/dividends`, `PUT /api/admin/dividends/:id`, `DELETE /api/admin/dividends/:id`, `PATCH /api/admin/dividends/:id/publish`, `PATCH /api/admin/dividends/:id/unpublish`.
- Complete Dividend Management UI (`/admin/dividends`) with search, NSE/BSE filters, Draft/Published status pills, multi-field sorting, and pagination.
- Add & Edit Announcement Form (`/admin/add-dividend`, `/admin/dividends/edit/:id`) with 14 fields, date sequence validation, duplicate filing prevention, and audit tracking (`createdBy`, `lastModifiedBy`).
- Strict Publication Security: Drafts remain completely invisible across all public endpoints (`/api/dividends`, `/api/dividends/upcoming`, `/api/dividends/calendar`, `/api/dividends/:id`, `/api/dashboard/stats`). Publishing immediately exposes records live; unpublishing immediately purges them.
- Admin overview dashboard integrated with live MongoDB metrics (Total Filings, Published Live, Pending Drafts, Requires Review, Tracked Equities) and Recently Added Announcements table.
- 16 new automated test suites in `adminDividends.test.js`; **89 total automated tests** passing across the full project.

### ✅ Phase 6: Automated Dividend Ingestion & Conflict Detection (Completed & Verified)
- Modular Source Adapter Architecture (`BaseSourceAdapter`, `NseCorporateActionAdapter`, `BseCorporateActionAdapter`, `VerifiedFilingAdapter`, `adapterRegistry`).
- Data Normalization Engine (`normalizationService.js`): standardizes Indian equities, corporate suffixes, dates, dividend per share (DPS), and financial years (`FY YYYY-YY`).
- Automated Corporate Action Detection: ingests announcements strictly in `Draft` status with `origin = 'Automatic'` and `verificationStatus = 'Pending_Review'`. Automated data never self-publishes.
- Duplicate Detection & Idempotency: composite duplicate search (`stockSymbol`, `financialYear`, `dividendType`, `announcementDate`/`exDividendDate`) skips redundant filings.
- Manual Precedence & Conflict Detection (`ingestionService.js`): manual records always take precedence over automated feeds. Conflicting field discrepancies generate immutable `DividendConflict` records for administrator review without overwriting existing data.
- Conflict Resolution Operations (`adminConflictController.js`): endpoints supporting `Keep_Existing`, `Apply_Incoming`, and `Custom_Merge` actions with audit trail tracking.
- Sync Reliability & Scheduling (`syncScheduler.js`): concurrency mutex lock, exponential backoff retries, server restart crash recovery, and idempotent execution logging in `DataSyncLog`.
- Admin Sync Dashboard UI (`/admin/sync`): overview metrics, side-by-side conflict comparisons, one-click resolution controls, and sync execution log viewer.
- **Data Source Compliance Gate**: Automated live querying of undocumented exchange web portal endpoints is strictly disabled for production synchronization in compliance with NSE Data & Analytics and BSE Data Licensing terms. Mock feeds and verified regulatory filings remain active for testing and development. Adapter interfaces are preserved for licensed enterprise feeds (`NSE_DATA_LICENSE_KEY`, `BSE_DATA_LICENSE_KEY`).
- **121 total automated tests** (11 client tests + 110 server tests) passing with 100% success rate across 9 test suites.

### ✅ Phase 7: Market Data Integration & Portfolio Tracking (Completed & Verified)
- **Modular Market Data Provider Architecture** (`BaseMarketDataProvider`, `ReferenceMarketDataProvider`, `MockMarketDataProvider`, `marketDataService`): supports stock quotes, benchmark index quotes (NIFTY 50 & SENSEX), historical price series, and health checks.
- **Transparent Data Classification Engine**: enforces standardized labels (`REAL_TIME`, `DELAYED`, `END_OF_DAY`, `CACHED`, `DEMO`, `UNAVAILABLE`). Implements strict latency demotion rule: any quote with `delayMinutes > 0` is automatically demoted from `REAL_TIME` to `DELAYED`. System never invents prices or presents delayed/simulated prices as live.
- **In-Memory TTL Caching**: 60-second in-memory quote cache serving repeat queries with explicit `CACHED` classification and falling back to cached prices if upstream providers fail.
- **End-User Registration & Authentication**: dedicated user auth API (`/api/user/auth/register`, `/api/user/auth/login`, `/api/user/auth/me`, `/api/user/auth/logout`) with bcrypt password hashing, HttpOnly session cookies (`__Host-dt_token` / `dt_token`), session-bound CSRF defense, and rate-limiting. Regular users are strictly assigned `role = 'user'`.
- **Phase 4 Administrator Boundary Preservation**: dedicated admin portal (`/api/auth/login`) still rejects non-admin accounts with `403 Forbidden` (`ADMIN_ONLY`), and admin endpoints (`/api/admin/*`) remain strictly guarded.
- **Multi-Tenant Portfolio Tracking UI & REST API** (`/portfolio`, `/api/portfolio`):
  - Holdings CRUD: stock symbol, exchange, shares, purchase price, purchase date, notes.
  - Server-side valuation: computes invested cost, market valuation using verified backend quotes, unrealized P&L (₹ and %), and yield on cost.
  - Asset Allocation Breakdown: visual progress bar and holding percentage distribution.
  - Multi-tenant data isolation: users can only view and mutate their own holdings.
- **Dividend Entitlement Engine & Ex-Date Eligibility Rules**:
  - Automatically identifies matching published dividend announcements for portfolio holdings.
  - Strictly enforces ex-dividend eligibility rule: a holding is eligible for payout if and only if acquired on or before the ex-dividend date (`purchaseDate <= exDividendDate`).
  - Ineligible holdings (acquired after ex-date) display `Ineligible (Post-Ex Date)` with estimated payout of ₹0.00.
  - Prominent financial disclaimer that estimated entitlement requires beneficial ownership on the company record date and official board approval.
- **Public UI Verification**: visually inspected across `/`, `/upcoming-dividends`, `/calendar`, `/stocks`, `/stocks/:symbol`, `/portfolio`, `/calculator`, and `/about` with browser subagent verification.
- **142 total automated tests** (11 client tests + 131 server tests) passing with 100% success rate across 10 test suites, with zero regressions.

### ✅ Phase 8: Automation Reliability, Monitoring & Notifications (Completed & Verified)
- **Phase 7 Financial Logic Safeguards**:
  - Exchange trading calendar (`tradingCalendar.js`) with NSE/BSE holiday and weekend skipping to determine cum-dividend dates, supporting official published cum-dividend dates and flagging exceptional settlements (`T+0`, missing dates, inconsistent record dates) as `Pending Verification`.
  - Transaction ledger (`Portfolio.transactions`) supporting multiple `BUY`s, partial `SELL`s, weighted-average cost basis, realized & unrealized P&L, oversell prevention (`400 INSUFFICIENT_SHARES`), and explicit gross P&L disclosures (excluding brokerage, charges, and taxes).
- **Distributed Synchronization Reliability**:
  - MongoDB-backed distributed lease (`SyncLock`, `distributedLockService.js`) with atomic `findOneAndUpdate` acquisition, `E11000` mutual exclusion, lease expiration, heartbeat renewal, owner-verified release, and abandoned job recovery.
  - Configurable exponential backoff retries, idempotent sync execution, and compliance restrictions preserved on NSE/BSE adapters.
- **Administrator & Portfolio Notifications**:
  - `Notification` model with compound indexes and 90-day TTL retention policy.
  - Admin operational alerts (`SYNC_FAILED`, `SYNC_PARTIAL`, `CONFLICT_DETECTED`, `CONFLICT_RESOLVED`, `PENDING_REVIEW`, `ADAPTER_STATUS_CHANGED`) with read/unread tracking and deep links (`/admin/sync`, `/admin/dividends`, `/admin/monitoring`).
  - User portfolio notification centre (`/api/portfolio/notifications`, `/portfolio`) for upcoming published dividends, date changes, eligibility changes, and unavailable market data — with user-controlled preferences and strict non-guaranteed disclosures.
- **Operational Background Job Monitoring (`/admin/monitoring`, `/api/admin/monitoring`, `/api/health`)**:
  - Separates application health, database readiness, and background job health (scheduler state, distributed lock status, last success/failure, running jobs, durations, retries, adapter health, recent errors).
- **162 total automated tests** (151 backend tests across 8 suites + 11 client tests across 3 suites) passing with 100% success rate, plus persistent MongoDB verification and clean Vite production build.

### ⏳ Phase 9: Next Stage (Pending Explicit Approval)
