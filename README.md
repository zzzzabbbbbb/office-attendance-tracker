# WeWork Attendance Compliance System

A comprehensive office attendance tracking and compliance reporting system that integrates with WeWork keycard data to monitor employee attendance, generate reports, and ensure compliance with office attendance policies.

## Overview

This system automates the entire attendance workflow from raw WeWork badge swipe data to interactive dashboards and formal PDF reports. It uses a **dual-write architecture**: Google Apps Script handles data ingestion and PDF generation, while a Firebase backend powers a modern web dashboard with real-time analytics.

**Lines of Code:** ~14,700 (JavaScript + HTML)

## Architecture

```
WeWork CSV Files (Email / Drive / Gmail)
        │
        ▼
┌──────────────────────┐
│   Ingestor/Data.js   │  Google Apps Script
│  - Parse WeWork CSVs │
│  - Resolve aliases   │
│  - Validate roster   │
│  - Audit sampling    │
└────────┬─────────────┘
         │
         ├──────────────────────┐
         ▼                      ▼
┌─────────────────┐   ┌──────────────────────┐
│  Google Sheets   │   │  Firestore Database  │
│  (Entries, etc.) │   │  (your-firebase-project)  │
└────────┬─────────┘   └──────────┬───────────┘
         │                        │
         ▼                        ▼
┌─────────────────┐   ┌──────────────────────┐
│  Backend/main.js │   │  Cloud Functions API │
│  (GAS analytics) │   │  (Node.js, cached)   │
└────────┬─────────┘   └──────────┬───────────┘
         │                        │
         ▼                        ▼
┌─────────────────┐   ┌──────────────────────┐
│  Frontend/UI    │   │  Firebase Hosting     │
│  (GAS Web App)  │   │  (Modern SPA)         │
│                 │   │  - Google Sign-In     │
│  PDF Generator  │   │  - Week/Person/Quarter│
│  - Monthly PDFs │   │  - WFH management     │
│  - Quarter PDFs │   │  - Justifications     │
└─────────────────┘   └──────────────────────┘
```

## Features

### Data Ingestion
- Automatic Gmail integration: fetches WeWork CSV/Excel attachments from email
- Google Drive folder monitoring for manual uploads
- Flexible header parsing with strict column matching and detailed logging
- Robust date parsing: Excel serial numbers, `YYYY-MM-DD`, `MM/DD/YYYY`, `DD-Mon-YYYY`, and more
- Email alias resolution and name normalization via `EmailAliases` sheet
- Deduplication (earliest swipe per person per day)
- Quality assurance via random sampling (30 records per ingestion)
- Audit logging with column selection, OUT_ROSTER emails, and per-file sheet info
- **Dual-write**: simultaneously writes to Google Sheets and Firestore

### Analytics Engine
- **Weekly View**: Team-level lates and absences for current week
- **Person View**: Individual attendance timeline with monthly drill-down
- **Quarter View**: 13-week rolling team performance metrics
- Configurable schedules per team and per person
- Work-from-home (WFH) tracking with management modal
- Justification system for approved absences/lates
- Status overrides (global, team-level, person-level)

### Metrics Calculated
- **Attendance %**: Present days / Expected days × 100
- **Compliance %**: On-time days / (Present − Justified Late) × 100
- **Total Score**: Attendance % × Compliance % / 100

### Reports
- **Monthly Individual Reports**: PDF with person's metrics, daily timeline, and trends
- **Quarterly Team Reports**: PDF with team aggregates and all member metrics
- Comparison with previous periods
- Charts and visual indicators

### Web Dashboard (Firebase)
- Modern responsive UI with Google Sign-In (popup auth)
- Team selector tabs with interactive filters (All, Late, Absent, On-Time, Excluded, Special)
- Color-coded status badges and dynamic tables
- WFH management modal (per-person rules)
- Justification and override editing
- Report generation buttons
- In-memory caching with `minInstances: 1` for fast cold starts

## Project Structure

```
attendance-compliance-system/
├── Backend/
│   ├── main.js                       # GAS core analytics engine
│   └── SheetStandardization.js       # Sheet setup and validation
├── Frontend/
│   └── UI.html                       # GAS interactive web dashboard
├── Ingestor/
│   └── Data.js                       # WeWork data ingestion (dual-write)
├── PDF generator/
│   ├── DocTemplate.js                # Template creation utilities
│   ├── PdfMonthlyTemplate.html       # Monthly report template
│   └── PdfQuarterTemplate.html       # Quarterly report template
├── attendance-firebase/              # Firebase backend
│   ├── firebase.json                 # Firebase project config
│   ├── firestore.rules               # Security rules
│   ├── firestore.indexes.json        # Composite indexes
│   ├── functions/
│   │   ├── index.js                  # Cloud Functions entry point
│   │   ├── package.json
│   │   └── src/
│   │       ├── config.js             # Teams, schedules, feature flags
│   │       ├── api/
│   │       │   ├── router.js         # Request routing
│   │       │   ├── read.js           # Read endpoints (week, person, quarter)
│   │       │   └── write.js          # Write endpoints (justifications, WFH)
│   │       ├── compute/
│   │       │   ├── week.js           # Weekly metrics computation
│   │       │   ├── person.js         # Person metrics computation
│   │       │   ├── quarter.js        # Quarterly metrics computation
│   │       │   └── utils.js          # Shared date/time utilities (noon UTC)
│   │       └── db/
│   │           ├── cache.js          # In-memory TTL cache
│   │           ├── entries.js        # Attendance entries
│   │           ├── justifications.js # Justification CRUD
│   │           ├── overrides.js      # Status overrides
│   │           ├── schedules.js      # Schedule rules
│   │           └── wfh.js            # WFH rules CRUD
│   ├── hosting/
│   │   ├── index.html                # SPA entry point
│   │   ├── css/styles.css
│   │   └── js/
│   │       ├── firebase-init.js      # Firebase SDK initialization
│   │       ├── api.js                # API client
│   │       └── app.js                # Dashboard UI logic
│   └── scripts/
│       ├── migrate-data.js           # Sheets → Firestore migration
│       ├── deploy.sh                 # Deployment helper
│       └── package.json
└── README.md
```

## Setup

### Prerequisites
- Google Workspace account
- Node.js 18+ and npm
- clasp CLI: `npm install -g @google/clasp`
- Firebase CLI: `npm install -g firebase-tools`

### Google Apps Script (Ingestor + Backend)

1. **Clone the repository**
   ```bash
   git clone https://github.com/your-user/office-attendance-tracker.git
   cd attendance-compliance-system
   ```

2. **Set up Google Apps Script Properties**
   ```javascript
   PropertiesService.getScriptProperties().setProperties({
     'INGEST_TARGET_SSID': 'your-google-sheet-id',
     'INGEST_INBOX_FOLDER': 'your-drive-folder-id',
     'INGEST_GMAIL_SENDER': 'sender@wework.com'
   });
   ```

3. **Deploy with clasp**
   ```bash
   clasp login
   clasp create --type standalone --title "Attendance System"
   clasp push
   ```

4. **Run setup functions** in the Apps Script editor:
   - `setupIngestion()` — Initialize ingestion configuration
   - `standardizeSheet()` — Set up sheet structure and formats

### Firebase Backend

1. **Install dependencies**
   ```bash
   cd attendance-firebase/functions && npm install
   cd ../scripts && npm install
   ```

2. **Configure Firebase**
   ```bash
   firebase login
   firebase use --add    # Select your project
   ```

3. **Migrate existing data** (if upgrading from GAS-only)
   ```bash
   cd attendance-firebase/scripts
   node migrate-data.js
   ```

4. **Deploy**
   ```bash
   cd attendance-firebase
   firebase deploy
   ```

### Configuration

#### Teams
Edit the `TEAMS_ALLOWED` constant in both `Ingestor/Data.js` and `attendance-firebase/functions/src/config.js`:
```javascript
const TEAMS_ALLOWED = new Set(['HVO', 'Sales', 'CA', 'Support']);
```

#### Timezone
```javascript
const TZ = 'America/Mexico_City';
```

#### Schedules
Configure team schedules in the "Schedules" sheet:
- Team, Start Time, Grace Period, From Date

#### Email Aliases
Configure in the "EmailAliases" sheet:
- Alias Email → Canonical Email (for WeWork email mismatches)
- Alias Name → Canonical Email (for name-based resolution)

## Data Sheets

| Sheet | Purpose |
|-------|---------|
| **Entries** | Raw attendance data (auto-populated by ingestor) |
| **Roster** | Team member list with start dates and active status |
| **Schedules** | Per-team and per-person schedule rules |
| **Overrides** | Manual status overrides |
| **Justifications** | Late/absence justifications with notes |
| **WFH** | Work-from-home tracking |
| **EmailAliases** | Email and name normalization mappings |
| **IngestAudit** | Quality assurance metrics per ingestion run |
| **IngestAuditSamples** | Random sample validation |

## Scalability

| Resource | GAS Limit | Firebase |
|----------|-----------|----------|
| Execution time | 6 min/run | No limit |
| Data storage | 5M cells (Sheets) | 1GB free tier |
| Cache | 1MB (CacheService) | In-memory (unlimited) |
| Daily API calls | 20K/day | Pay-as-you-go |
| Cold start | N/A | ~1s (minInstances: 1) |

## Security

- Never commit `.env`, `.clasp.json`, `service-account.json`, or files with employee data
- Use `PropertiesService` for all sensitive IDs and credentials in GAS
- Firestore security rules restrict access to authenticated users
- Google Sign-In with domain-restricted access

## Author

Developed by Zabdiel Vazquez

## License

MIT License
