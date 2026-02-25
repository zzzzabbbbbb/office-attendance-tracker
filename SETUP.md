# Setup Guide

This guide walks you through setting up the WeWork Attendance Compliance System from scratch.

## Prerequisites

- Google Workspace account with access to:
  - Google Sheets
  - Google Drive
  - Gmail
  - Google Apps Script
- Node.js and npm installed (for clasp deployment)

## Step 1: Create Google Sheet

1. Create a new Google Sheet for your attendance data
2. Copy the Sheet ID from the URL:
   ```
   https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID_HERE/edit
   ```
3. Save this ID - you'll need it for configuration

## Step 2: Create Drive Folder for CSV Uploads

1. Create a folder in Google Drive for WeWork CSV file uploads
2. Copy the Folder ID from the URL:
   ```
   https://drive.google.com/drive/folders/YOUR_FOLDER_ID_HERE
   ```
3. Save this ID - you'll need it for configuration

## Step 3: Deploy Code with clasp

### Install clasp
```bash
npm install -g @google/clasp
```

### Login to Google
```bash
clasp login
```

### Create new Apps Script project
```bash
clasp create --type standalone --title "WeWork Attendance System"
```

This will create a `.clasp.json` file (which is git-ignored for security).

### Push code to Apps Script
```bash
clasp push
```

## Step 4: Configure Script Properties

You have two options to configure the system:

### Option A: Update Default Values (Recommended for first-time setup)

1. Open `Ingestor/Data.js`
2. Update these lines at the top:
   ```javascript
   const DEFAULT_TARGET_SSID = 'YOUR_GOOGLE_SHEET_ID_HERE'; // Replace with your Sheet ID
   const DEFAULT_INBOX_FOLDER_ID = 'YOUR_DRIVE_FOLDER_ID_HERE'; // Replace with your Folder ID
   const DEFAULT_GMAIL_SENDER = 'sender@wework.com'; // Replace with WeWork sender email
   ```
3. Save and run `clasp push`
4. In Apps Script editor, run the `setupIngestion()` function
5. Grant necessary permissions when prompted

### Option B: Set Properties Manually

1. Open your Apps Script project in the web editor
2. Go to Project Settings > Script Properties
3. Add the following properties:

| Property | Value | Description |
|----------|-------|-------------|
| `INGEST_TARGET_SSID` | Your Google Sheet ID | Main data sheet |
| `INGEST_INBOX_FOLDER` | Your Drive Folder ID | CSV upload folder |
| `INGEST_GMAIL_SENDER` | `sender@wework.com` | WeWork email sender |

## Step 5: Run Initial Setup

In the Apps Script editor:

1. Open `Ingestor/Data.js`
2. Run the function `setupIngestion()`
3. Grant permissions when prompted:
   - Read/write Google Sheets
   - Read/write Google Drive
   - Read Gmail
   - Send email (for notifications)

This will:
- Verify your configuration
- Create necessary sheet tabs (Entries, IngestAudit, etc.)
- Set up proper formatting

## Step 6: Configure Teams and Schedules

### Edit Team Configuration

In `Ingestor/Data.js`, update teams if needed:
```javascript
const TEAMS_ALLOWED = new Set(['HVO', 'Sales', 'CA']); // Your teams here
```

### Set Up Schedules Sheet

In your Google Sheet, create a "Schedules" tab with columns:
- `Team`: Team name (or leave blank for person-specific)
- `Email`: Person's email (or leave blank for team-wide)
- `Start Time`: Expected arrival time (e.g., "9:00 AM")
- `Grace Period`: Minutes of grace (e.g., "15")
- `From Date`: When this schedule applies (YYYY-MM-DD)

Example:
| Team | Email | Start Time | Grace Period | From Date |
|------|-------|------------|--------------|-----------|
| Sales | | 9:00 AM | 15 | 2024-01-01 |
| HVO | | 8:30 AM | 10 | 2024-01-01 |
| CA | | 9:00 AM | 15 | 2024-01-01 |

## Step 7: Set Up Roster

Create a "Roster" tab with columns:
- `Canonical Email`: Primary email address
- `Team`: Team name (Sales, HVO, CA, etc.)
- `Name`: Full name
- `Start Date`: Hire date (YYYY-MM-DD)
- `Active`: TRUE or FALSE

Example:
| Canonical Email | Team | Name | Start Date | Active |
|----------------|------|------|------------|--------|
| john@company.com | Sales | John Doe | 2024-01-15 | TRUE |
| maria@company.com | HVO | Maria Garcia | 2024-02-01 | TRUE |

## Step 8: Deploy Web App

1. In Apps Script editor, click "Deploy" → "New deployment"
2. Select type: "Web app"
3. Configure:
   - Description: "Attendance Dashboard"
   - Execute as: "Me"
   - Who has access: "Anyone within [your organization]"
4. Click "Deploy"
5. Copy the web app URL
6. Share with your team

## Step 9: Set Up Automated Ingestion

### Create Time-Based Trigger

1. In Apps Script editor, click on the clock icon (Triggers)
2. Click "+ Add Trigger"
3. Configure:
   - Function: `ingestNow`
   - Deployment: Head
   - Event source: Time-driven
   - Type: Day timer
   - Time of day: Choose appropriate time (e.g., "6am to 7am")
4. Click "Save"

This will automatically ingest new WeWork data daily.

## Step 10: Configure Gmail Integration (Optional)

If you want automatic email fetching:

1. Ensure the WeWork sender email is set in properties (Step 4)
2. The system will automatically:
   - Search for emails from the configured sender
   - Download CSV attachments
   - Process and mark as done with label "Ingested-WeWork"

## Verification

### Test Ingestion

1. Place a WeWork CSV file in your Drive folder
2. Run `ingestNow()` from Apps Script editor
3. Check the "Entries" sheet - you should see data populated
4. Check "IngestAudit" sheet for quality metrics

### Test Dashboard

1. Open the web app URL
2. You should see:
   - Team selector tabs
   - Week/month/quarter navigation
   - Data populated from your sheet

### Test Reports

1. In the dashboard, select a person
2. Click "Generate Monthly Report"
3. Check your Drive folder for the generated PDF

## Troubleshooting

### "Falta TARGET_SSID" Error
- Script properties are not configured
- Run `setupIngestion()` or manually set properties (Step 4)

### "Permission denied" Error
- Re-run the setup function and grant all requested permissions
- Check that your Google account has access to the Sheet/Drive/Gmail

### No data appearing in dashboard
- Verify CSV files are in the correct Drive folder
- Run `ingestNow()` manually to check for errors
- Check Apps Script execution logs for error messages

### Gmail integration not working
- Verify GMAIL_SENDER property is set correctly
- Check that emails from WeWork are not filtered/blocked
- Look for the "Ingested-WeWork" label in Gmail

## Next Steps

- Configure WFH (Work from Home) rules in the "WFH" sheet
- Set up justifications workflow
- Customize report templates in `PDF generator/` folder
- Add email aliases in "EmailAliases" sheet if needed

## Security Reminders

- Never share your `.clasp.json` file
- Keep Script Properties private (they contain sensitive IDs)
- Restrict Sheet/Drive access to authorized personnel only
- Review Apps Script permissions regularly

## Support

For issues or questions, review the main [README.md](README.md) or check the code comments in each file.
