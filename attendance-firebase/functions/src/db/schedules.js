'use strict';

const admin = require('firebase-admin');
const { COL_SCHEDULES, GRACE_MINUTES, DEFAULT_THRESHOLD_MIN } = require('../config');
const { safeFromISO_, iso_, personKey_ } = require('../compute/utils');
const { cached } = require('./cache');

const db = () => admin.firestore();

function readSchedules() {
  return cached('schedules', _readSchedulesUncached);
}

async function _readSchedulesUncached() {
  const out = { byTeam: new Map(), byPerson: new Map() };

  const snap = await db().collection(COL_SCHEDULES).get();

  snap.forEach(doc => {
    const d = doc.data();
    const fromDate = d.effectiveFromISO ? safeFromISO_(d.effectiveFromISO) : null;
    if (!fromDate) return;

    const sMin = d.startTimeMinutes != null ? Number(d.startTimeMinutes) : null;
    if (sMin == null) return;

    const grace = d.graceMinutes != null ? Number(d.graceMinutes) : GRACE_MINUTES;

    const rule = {
      from: fromDate,
      fromISO: d.effectiveFromISO,
      startMin: sMin,
      grace,
      threshold: sMin + grace,
      weeks: [],
    };

    if (d.scope === 'person' && d.email) {
      const key = personKey_('', d.email);
      if (!out.byPerson.has(key)) out.byPerson.set(key, []);
      out.byPerson.get(key).push(rule);
    } else if (d.team) {
      const tUp = String(d.team).toUpperCase();
      if (!out.byTeam.has(tUp)) out.byTeam.set(tUp, []);
      out.byTeam.get(tUp).push(rule);
    }
  });

  // Sort rules by effective date ascending
  out.byPerson.forEach(arr => arr.sort((a, b) => a.from - b.from));
  out.byTeam.forEach(arr => arr.sort((a, b) => a.from - b.from));

  return out;
}

/**
 * Get the threshold (in minutes) for a specific person/team on a given date.
 * Mirrors thresholdFor_ from main.js.
 */
function thresholdFor(sched, teamUp, pKey, dateObj) {
  function findThreshold(rules) {
    if (!Array.isArray(rules) || !rules.length) return null;
    let best = null;
    for (const r of rules) {
      if (r.from && r.from.getTime() <= dateObj.getTime()) {
        best = r.threshold;
      }
    }
    return best;
  }

  // Person-specific first
  if (pKey && sched.byPerson.has(pKey)) {
    const t = findThreshold(sched.byPerson.get(pKey));
    if (t != null) return t;
  }
  // Then team-level
  if (teamUp && sched.byTeam.has(teamUp)) {
    const t = findThreshold(sched.byTeam.get(teamUp));
    if (t != null) return t;
  }
  // Default
  return DEFAULT_THRESHOLD_MIN;
}

module.exports = {
  readSchedules,
  thresholdFor,
};
