'use strict';

const functions = require('firebase-functions');
const { TEAMS_ALLOWED, isAllowedJustifier } = require('../config');
const { normalizeTeam_, personKey_, iso_ } = require('../compute/utils');
const { computeWeeks, computeWeekTeam } = require('../compute/week');
const { computePersonAll, getTeamRoster } = require('../compute/person');
const { getQuarterList, getPersonQuarterly, getTeamQuarterSummary } = require('../compute/quarter');
const { normalizeFlagInput, setFlagWithAudit } = require('../db/justifications');
const { setWFHRule, clearWFHRules, readWFH } = require('../db/wfh');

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

const handlers = {
  async getInitialPayload(data) {
    const weeks = await computeWeeks();
    const latestWeekISO = weeks.length ? weeks[weeks.length - 1].startISO : '';
    let week = null;
    if (latestWeekISO) week = await computeWeekTeam(latestWeekISO, weeks);
    return { meta: { teams: TEAMS_ALLOWED }, weeks, latestWeekISO, hasData: !!latestWeekISO, week };
  },

  async getWeekData(data) {
    const startISO = data.startISO ? String(data.startISO) : '';
    return computeWeekTeam(startISO);
  },

  async getTeamRoster(data) {
    return getTeamRoster(data.team ? String(data.team) : '');
  },

  async getPersonAll(data) {
    return computePersonAll(
      data.team ? String(data.team) : '',
      data.key ? String(data.key) : '',
    );
  },

  async getPersonBootstrap(data) {
    const teamLabel = normalizeTeam_(data.team ? String(data.team) : '');
    const keyInput = data.key ? String(data.key).toLowerCase() : '';
    const [roster, person] = await Promise.all([
      getTeamRoster(teamLabel),
      keyInput ? computePersonAll(teamLabel, keyInput) : Promise.resolve(null),
    ]);
    return { roster, person };
  },

  async getQuarterList() {
    return getQuarterList();
  },

  async getPersonQuarterly(data) {
    return getPersonQuarterly(
      data.team ? String(data.team) : '',
      data.key ? String(data.key) : '',
    );
  },

  async getQuarterSummary(data) {
    return getTeamQuarterSummary(
      data.team ? String(data.team) : '',
      data.quarterStartISO ? String(data.quarterStartISO) : '',
    );
  },

  async getQuarterBootstrap(data) {
    const team = data.team ? String(data.team) : '';
    const qISO = data.quarterStartISO ? String(data.quarterStartISO) : '';
    const [quarters, summary] = await Promise.all([
      getQuarterList(),
      qISO ? getTeamQuarterSummary(team, qISO) : Promise.resolve(null),
    ]);
    return { quarters, summary };
  },

  async getTeamWFH(data, viewerEmail) {
    if (!(await isAllowedJustifier(viewerEmail))) {
      throw new functions.https.HttpsError('permission-denied', 'Not authorized');
    }
    const team = data.team ? String(data.team) : '';
    const [roster, wfh] = await Promise.all([
      getTeamRoster(team),
      readWFH(),
    ]);

    function safeISO(d) {
      try { return d instanceof Date && !isNaN(d.getTime()) ? iso_(d) : ''; }
      catch (e) { return ''; }
    }
    function serializeRules(arr) {
      return (arr || []).map(r => ({
        fromISO: safeISO(r.from),
        toISO: safeISO(r.to),
        days: Array.isArray(r.days) ? r.days : [],
        note: String(r.note || 'WFH'),
      }));
    }

    const tUp = team.toUpperCase();
    const teamRules = wfh.byTeam && wfh.byTeam.has(tUp)
      ? serializeRules(wfh.byTeam.get(tUp))
      : [];
    const people = roster.map(p => {
      const pKey = personKey_('', p.email);
      const rules = wfh.byPerson && wfh.byPerson.has(pKey)
        ? serializeRules(wfh.byPerson.get(pKey))
        : [];
      return { name: p.name || '', email: p.email || '', key: p.key || '', rules };
    });
    return { team: String(team), people, teamRules };
  },

  async canViewerJustify(_data, viewerEmail) {
    return { email: viewerEmail, allowed: await isAllowedJustifier(viewerEmail) };
  },

  async setFlagWithAudit(data, viewerEmail) {
    const { team, email, name, dateISO, flag, note, expectedVersion } = data;
    if (!team || !dateISO) throw new functions.https.HttpsError('invalid-argument', 'Missing required fields');
    const desiredFlag = normalizeFlagInput(flag);
    if (desiredFlag === 'justified' && !(await isAllowedJustifier(viewerEmail))) {
      throw new functions.https.HttpsError('permission-denied', 'You are not allowed to justify this record.');
    }
    return setFlagWithAudit({
      team, email, name, dateISO, flag: desiredFlag,
      actorEmail: viewerEmail, clientTime: data.clientTime || '',
      context: data.context || '', note: note || '',
      expectedVersion: expectedVersion || '',
    });
  },

  async setWFHRule(data, viewerEmail) {
    if (!(await isAllowedJustifier(viewerEmail))) {
      throw new functions.https.HttpsError('permission-denied', 'WFH edit not allowed · contact your manager');
    }
    const { team, email, daysText, fromISO, toISO, note } = data;
    return setWFHRule({ team, email, daysText, fromISO, toISO, note });
  },

  async clearWFHRules(data, viewerEmail) {
    if (!(await isAllowedJustifier(viewerEmail))) {
      throw new functions.https.HttpsError('permission-denied', 'WFH edit not allowed · contact your manager');
    }
    const { scope, email, team } = data;
    return clearWFHRules({ scope, email, team });
  },
};

const api = functions
  .runWith({ minInstances: 1, memory: '512MB', timeoutSeconds: 120 })
  .https.onCall(async (data, context) => {
    const viewerEmail = requireAuth(context);
    const action = data && data.action;
    const handler = handlers[action];
    if (!handler) {
      throw new functions.https.HttpsError('invalid-argument', 'Unknown action: ' + action);
    }
    return handler(data, viewerEmail);
  });

module.exports = { api };
