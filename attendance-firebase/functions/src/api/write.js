'use strict';

const functions = require('firebase-functions');
const { isAllowedJustifier } = require('../config');
const { normalizeFlagInput, setFlagWithAudit } = require('../db/justifications');
const { setWFHRule, clearWFHRules } = require('../db/wfh');

const WARM = { minInstances: 1, memory: '512MB', timeoutSeconds: 60 };

// ── Auth guard ──

function requireAuth(context) {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Login required');
  }
  const email = context.auth.token.email || '';
  if (!email.endsWith('@yourcompany.com')) {
    throw new functions.https.HttpsError('permission-denied', 'Unauthorized domain');
  }
  return email;
}

// ── Write endpoints ──

/** Set a justification flag with audit trail */
const setFlagWithAuditFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  const viewerEmail = requireAuth(context);

  const { team, email, name, dateISO, flag, note, expectedVersion } = data || {};
  if (!team || !dateISO) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields');
  }

  const desiredFlag = normalizeFlagInput(flag);
  if (desiredFlag === 'justified' && !isAllowedJustifier(viewerEmail)) {
    throw new functions.https.HttpsError('permission-denied', 'You are not allowed to justify this record.');
  }

  const result = await setFlagWithAudit({
    team,
    email,
    name,
    dateISO,
    flag: desiredFlag,
    actorEmail: viewerEmail,
    clientTime: data.clientTime || '',
    context: data.context || '',
    note: note || '',
    expectedVersion: expectedVersion || '',
  });

  return result;
});

/** Check if the current viewer can justify records */
const canViewerJustify = functions.runWith(WARM).https.onCall(async (data, context) => {
  const email = requireAuth(context);
  return { email, allowed: isAllowedJustifier(email) };
});

/** Set a WFH recurring rule */
const setWFHRuleFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  const viewerEmail = requireAuth(context);

  if (!isAllowedJustifier(viewerEmail)) {
    throw new functions.https.HttpsError('permission-denied', 'WFH edit not allowed \u00b7 contact your manager');
  }

  const { team, email, daysText, fromISO, toISO, note } = data || {};
  return setWFHRule({ team, email, daysText, fromISO, toISO, note });
});

/** Clear WFH rules (by email, team, or all) */
const clearWFHRulesFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  const viewerEmail = requireAuth(context);

  if (!isAllowedJustifier(viewerEmail)) {
    throw new functions.https.HttpsError('permission-denied', 'WFH edit not allowed \u00b7 contact your manager');
  }

  const { scope, email, team } = data || {};
  return clearWFHRules({ scope, email, team });
});

module.exports = {
  setFlagWithAudit: setFlagWithAuditFn,
  canViewerJustify,
  setWFHRule: setWFHRuleFn,
  clearWFHRules: clearWFHRulesFn,
};
