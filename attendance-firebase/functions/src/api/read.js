'use strict';

const functions = require('firebase-functions');
const { TEAMS_ALLOWED } = require('../config');
const { normalizeTeam_ } = require('../compute/utils');
const { computeWeeks, computeWeekTeam } = require('../compute/week');
const { computePersonAll, getTeamRoster } = require('../compute/person');
const { getQuarterList, getPersonQuarterly, getTeamQuarterSummary } = require('../compute/quarter');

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

// ── Read endpoints ──

/** Bootstrap payload for first paint */
const getInitialPayload = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);

  const weeks = await computeWeeks();
  const latestWeekISO = weeks.length ? weeks[weeks.length - 1].startISO : '';
  let week = null;
  if (latestWeekISO) {
    week = await computeWeekTeam(latestWeekISO, weeks);
  }

  return {
    meta: { teams: TEAMS_ALLOWED },
    weeks,
    latestWeekISO,
    hasData: !!latestWeekISO,
    week,
  };
});

/** Week view data (late & absent) */
const getWeekData = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const startISO = data && data.startISO ? String(data.startISO) : '';
  return computeWeekTeam(startISO);
});

/** Team roster (distinct persons) */
const getTeamRosterFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const team = data && data.team ? String(data.team) : '';
  return getTeamRoster(team);
});

/** Full person data with metrics */
const getPersonAllFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const team = data && data.team ? String(data.team) : '';
  const key = data && data.key ? String(data.key) : '';
  return computePersonAll(team, key);
});

/** Person bootstrap (roster + person data in one call) */
const getPersonBootstrap = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const team = data && data.team ? String(data.team) : '';
  const keyInput = data && data.key ? String(data.key) : '';

  const teamLabel = normalizeTeam_(team);
  const [roster, person] = await Promise.all([
    getTeamRoster(teamLabel),
    keyInput ? computePersonAll(teamLabel, keyInput.toLowerCase()) : Promise.resolve(null),
  ]);

  return { roster, person };
});

/** List of available quarters */
const getQuarterListFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  return getQuarterList();
});

/** Person's quarterly metrics */
const getPersonQuarterlyFn = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const team = data && data.team ? String(data.team) : '';
  const key = data && data.key ? String(data.key) : '';
  return getPersonQuarterly(team, key);
});

/** Team quarter summary (all people) */
const getQuarterSummary = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const team = data && data.team ? String(data.team) : '';
  const quarterStartISO = data && data.quarterStartISO ? String(data.quarterStartISO) : '';
  return getTeamQuarterSummary(team, quarterStartISO);
});

/** Quarter bootstrap (quarter list + team summary in one call) */
const getQuarterBootstrap = functions.runWith(WARM).https.onCall(async (data, context) => {
  requireAuth(context);
  const team = data && data.team ? String(data.team) : '';
  const quarterStartISO = data && data.quarterStartISO ? String(data.quarterStartISO) : '';

  const [quarters, summary] = await Promise.all([
    getQuarterList(),
    quarterStartISO ? getTeamQuarterSummary(team, quarterStartISO) : Promise.resolve(null),
  ]);

  return { quarters, summary };
});

module.exports = {
  getInitialPayload,
  getWeekData,
  getTeamRoster: getTeamRosterFn,
  getPersonAll: getPersonAllFn,
  getPersonBootstrap,
  getQuarterList: getQuarterListFn,
  getPersonQuarterly: getPersonQuarterlyFn,
  getQuarterSummary,
  getQuarterBootstrap,
};
