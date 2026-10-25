# Aged Receivables, Offline Technician Sync & UAE FTA Audit File (FAF) System

Architecture and implementation plan to deliver three mission-critical enterprise modules for **WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C** in Abu Dhabi & Al Ain, UAE:
1. **Aged Receivables & Overdue Debt Collection Dashboard (30 / 60 / 90+ Days)** integrated in both the Billing & Accounting Manager and the Official Reports & Export Center.
2. **Offline Visit Recording & Automated Cloud Sync** for field technicians operating in basement kitchens and underground grease trap rooms with zero signal.
3. **Official UAE Federal Tax Authority (FTA) Tax Audit File (FAF) Engine** providing one-click standard CSV and XML exports for statutory VAT audits.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> The following decisions were confirmed during the interactive clarification interview:
> - **Aged Receivables Placement**: Implemented in **both** the Billing (`AccountingManager`) workflow for operational collection and in the **Official Reports & Export Center** for financial reporting and Excel/PDF generation.
> - **Offline Visit Synchronization**: Runs **automatically in the background** as soon as the technician's device reconnects to the network, with zero manual button required and real-time visual queue feedback.
> - **UAE FTA Audit File (FAF) Format**: Exportable in **both official CSV and structured XML** compliant with UAE Federal Decree-Law No. (8) on VAT.

---

## 1. Overview & Core Concept

### What It Delivers
- **Aged Debt & Overdue Collection Center**: Automatically calculates days-past-due for every unpaid invoice against client payment windows (`1-5`, `5-10`, `15-20`, etc.), categorizing delinquent balances into `<30 Days`, `31–60 Days`, `61–90 Days`, and `90+ Days (Critical)`. Equips collectors with one-click bilingual WhatsApp demand letters with official TRN, bank IBAN, and total balance breakdown.
- **Offline-Resilient Technician Job Slip Logging**: Allows drivers and technicians in signal dead-zones to complete visits, capture before/after photos, and record client e-signatures without errors. Visits queue locally in structured storage and seamlessly push to Firestore upon signal restoration.
- **Official UAE FTA Tax Audit File (FAF) Exporter**: Generates official Federal Tax Authority Audit Files in compliant `.csv` and `.xml` schemas, encapsulating company TRN (`104505164800003`), general ledger rollups, standard-rated 5% supplies, and deductible input tax purchases.

### Target Audience & Key Personas
- **Accounting & Collections Officer**: Identifies delayed payments, tracks high-risk accounts, and distributes official statements of account and payment notices.
- **Field Operations Technicians & Drivers**: Completes scheduled and emergency jobs inside underground mall pits without worrying about cellular reception drops.
- **Company Owner & Tax Auditor**: Pulls statutory VAT audit files on demand during FTA compliance reviews.

---

## 2. User Experience & Visual Design

### A. Key User Flows

```
[FLOW 1: AGED RECEIVABLES & DEBT COLLECTION]
Accounting / Export Center ──> View 4 Aging Buckets (0-30d, 31-60d, 61-90d, 90+d)
                           ├──> Filter by Risk Tier / Sort by Highest Overdue Amount
                           ├──> Click "1-Click WhatsApp Demand Notice" (Pre-filled bilingual text)
                           └──> Export "Aged Receivables Ledger (.xlsx / .pdf)"

[FLOW 2: OFFLINE TECHNICIAN VISIT COMPLETION]
Technician in Basement (Offline) ──> Completes Clean & Collects E-Signature
                                 ├──> "Saved to Offline Queue (X Pending)" Status Badge
                                 ├──> Cellular / Wi-Fi Restored (window 'online' event)
                                 └──> Auto-Sync to Firestore & Toast "Visits Successfully Synced!"

[FLOW 3: FTA TAX AUDIT FILE (FAF) EXPORT]
Export Center ──> Select "FTA Tax Audit File (FAF)" Tab ──> Choose Tax Quarter
             ├──> Generate Direct FTA CSV (Pipe/Comma Delimited FTA Standard)
             └──> Generate Direct FTA XML (<AuditFile> Document with Line Items)
```

### B. Visual Identity, Color Strategy & Anti-Slop Discipline
- **Data-Dense SaaS Aesthetic**: Follows the `frontend-design` SaaS reference guidelines: flat surfaces, single-elevation containers, 1px borders (`border-slate-200 dark:border-slate-800`), and zero decorative pill badges for static metadata.
- **Aging Bucket Semantic Palette**:
  - **Current (<30 Days)**: Soft Indigo / Slate (`#4F46E5` / `#334155`).
  - **Attention (31–60 Days)**: Muted Amber (`#D97706`).
  - **Severe (61–90 Days)**: Deep Orange (`#EA580C`).
  - **Critical (90+ Days)**: High-contrast Crimson (`#DC2626`).
- **Tabular Figures**: All currency amounts, TRNs, days counts, and timestamps strictly utilize monospace tabular numerals (`font-mono font-bold tracking-tight`) to avoid layout shift.
- **Offline Indicator**: A subtle, non-intrusive status banner appearing only when offline or when unsynced items exist: `⚡ Offline Mode: 2 visits queued for cloud sync`.

---

## 3. Key Product Decisions & Trade-Offs

| Decision | Chosen Approach | Rationale & Trade-Off |
| :--- | :--- | :--- |
| **Aging Days Calculation** | Calculated dynamically from `dueDate` (or end of payment window) against today's local date. | Ensures aging buckets update in real-time daily without requiring scheduled cron jobs or database batch migrations. |
| **Offline Persistence Store** | Dual-layer: `IndexedDB` with fallback to `localStorage` serialized JSON queue. | Supports large payload sizes (compressed photo thumbnails and Base64 signatures) that exceed `localStorage` limits. |
| **Auto-Sync Mechanism** | Event-driven listener on `window.addEventListener('online')` + heartbeat retry every 30s when queue > 0. | Minimizes battery and network consumption; guarantees data pushes the instant signal returns. |
| **FTA FAF Format** | Generates both compliant CSV and compliant XML according to UAE FTA specifications. | Different tax accounting softwares (Tally, Zoho Books, SAP, FTA Portal) accept either CSV or XML. Providing both ensures universal audit compliance. |

---

## 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────┐
│                          APLET STATE & UI                              │
├───────────────────────────────────┬────────────────────────────────────┤
│   AccountingManager.tsx           │   DataExportCenterModal.tsx        │
│   ├── Aging Summary KPI Cards     │   ├── 9th Tab: Aged Receivables    │
│   ├── Overdue Breakdown Table     │   └── 10th Tab: FTA FAF Exporter   │
│   └── WhatsApp Demand Drawer      │       ├── FAF CSV Downloader       │
│                                   │       └── FAF XML Downloader       │
├───────────────────────────────────┴────────────────────────────────────┤
│   TripView.tsx / ClientProfileModal.tsx / MunicipalLogBookModal.tsx    │
│   └── Integrated with Offline Queue Hook (useOfflineVisitSync)         │
└─────────────────────────────────┬──────────────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────┴──────────────────────────────────────┐
│                    OFFLINE & AUDIT ENGINES                             │
├────────────────────────────────────────────────────────────────────────┤
│   src/utils/offlineSync.ts                                             │
│   ├── queueOfflineServiceLog(logData, photos, signature)               │
│   ├── processOfflineQueue() ──> Firestore batch commits                │
│   └── subscribeToSyncStatus(listener) ──> Online / Syncing / Synced    │
├────────────────────────────────────────────────────────────────────────┤
│   src/utils/ftaAuditGenerator.ts                                       │
│   ├── generateFafCsv(billingRecords, expenses, companyInfo, period)    │
│   └── generateFafXml(billingRecords, expenses, companyInfo, period)    │
└─────────────────────────────────┬──────────────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────┴──────────────────────────────────────┐
│                    FIRESTORE CLOUD PERSISTENCE                         │
│   ai-studio-d29c93eb-a8c2-4315-a34b-bc94b700b1b5                       │
│   Collections: 'billing_records', 'service_logs', 'expenses'           │
└────────────────────────────────────────────────────────────────────────┘
```

### Key Modules to Create and Update

1. **`src/utils/ftaAuditGenerator.ts`** *(New File)*:
   - Implements UAE FTA Tax Audit File (FAF v1.0.0) generation.
   - Extracts Company Profile (Name in English & Arabic, TRN, Tax Period).
   - Aggregates General Ledger summary (Gross Revenue, Total 5% Output VAT, Total Input VAT).
   - Generates line-by-line supply records and purchase records.
   - Exports both `.csv` and formatted `.xml` files with proper download triggers.

2. **`src/utils/offlineSync.ts`** *(New File)*:
   - Manages client-side queue of pending service logs, photos, and signatures.
   - Listens to browser `online`/`offline` lifecycle events.
   - Auto-executes Firestore `addDoc` operations upon reconnection.
   - Exposes `useOfflineSync` hook with reactive counters: `isOnline`, `pendingCount`, `isSyncing`.

3. **`src/components/AccountingManager.tsx`** *(Update)*:
   - Adds an **"Aged Receivables & Collections (30 / 60 / 90+ Days)"** sub-view and filter.
   - Displays 4 KPI risk buckets with total overdue amounts.
   - Provides quick WhatsApp payment demand generator with pre-formatted invoice breakdown and company bank account details.

4. **`src/components/DataExportCenterModal.tsx`** *(Update)*:
   - Adds **Aged Receivables Report Tab** with Excel & PDF exports.
   - Adds **FTA Tax Audit File (FAF) Tab** with one-click **Download FAF CSV** and **Download FAF XML** buttons.

5. **`src/components/TripView.tsx` & Service Log Modals** *(Update)*:
   - Wraps completion submission with `queueOfflineServiceLog` fallback so field visits are never blocked by poor network connectivity.
   - Displays real-time offline status indicator when visits are awaiting transmission.
