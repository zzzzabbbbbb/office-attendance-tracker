#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# ── Pre-flight checks ──
if grep -q 'YOUR_' .firebaserc 2>/dev/null; then
  echo "ERROR: Update .firebaserc with your actual Firebase project ID first."
  echo "  File: .firebaserc"
  exit 1
fi

if grep -q 'YOUR_' hosting/js/firebase-init.js 2>/dev/null; then
  echo "ERROR: Update hosting/js/firebase-init.js with your Firebase config values."
  echo "  Replace: apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId"
  exit 1
fi

echo "=== Step 1/4: Install Cloud Functions dependencies ==="
cd functions
npm ci --production
cd ..

echo ""
echo "=== Step 2/4: Deploy Firestore rules + indexes ==="
firebase deploy --only firestore:rules,firestore:indexes

echo ""
echo "=== Step 3/4: Deploy Cloud Functions ==="
firebase deploy --only functions

echo ""
echo "=== Step 4/4: Deploy Hosting ==="
firebase deploy --only hosting

echo ""
echo "=== Deploy complete ==="
echo ""
echo "Remaining manual steps:"
echo "  1. Set FIRESTORE_PROJECT_ID in Ingestor.js to enable Firestore dual-write"
echo "  2. Set GAS_PDF_URL in hosting/js/firebase-init.js to your GAS web app URL"
echo "  3. Enable Google sign-in provider in Firebase Console → Authentication → Sign-in method"
echo "  4. Add your domain to Firebase Console → Authentication → Settings → Authorized domains"
echo "  5. Grant the GAS service account 'Cloud Datastore User' role in GCP IAM"
echo "  6. Run the data migration: cd scripts && node migrate-data.js"
