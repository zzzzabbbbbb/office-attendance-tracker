'use strict';

const admin = require('firebase-admin');
const { COL_ENTRIES, TEAMS_UP_SET, TEAM_CANON } = require('../config');
const { personKey_, parseCellDate_, iso_, dateOnly_, safeFromISO_ } = require('../compute/utils');

const db = () => admin.firestore();

/**
 * Read all entries for a specific team and optional date range.
 * Returns { rows, dayStatusMap } matching the GAS readEntries_ shape.
 *
 * @param {object} opts
 * @param {string} [opts.team] - Team name (uppercased for query)
 * @param {string} [opts.startISO] - Start date ISO (inclusive)
 * @param {string} [opts.endISO] - End date ISO (inclusive)
 * @returns {{ rows: Array, dayStatusMap: Map }}
 */
async function readEntries(opts = {}) {
  const { team, startISO, endISO } = opts;

  let query = db().collection(COL_ENTRIES);

  if (team) {
    const teamLabel = TEAM_CANON.get(team.toUpperCase()) || team;
    query = query.where('team', '==', teamLabel);
  }
  if (startISO) {
    query = query.where('dateISO', '>=', startISO);
  }
  if (endISO) {
    query = query.where('dateISO', '<=', endISO);
  }

  const snap = await query.get();
  const rows = [];
  const dayStatusMap = new Map();

  snap.forEach(doc => {
    const d = doc.data();
    const date = d.dateISO ? safeFromISO_(d.dateISO) : null;
    if (!date || !d.name) return;

    rows.push({
      name: d.name,
      team: d.team,
      date,
      minutes: d.minutes != null ? Number(d.minutes) : null,
      email: d.email || '',
      startDate: d.startDate ? safeFromISO_(d.startDate) : null,
    });

    if (d.dayStatus && d.dateISO) {
      dayStatusMap.set(d.dateISO, d.dayStatus);
    }
  });

  return { rows, dayStatusMap };
}

/**
 * Read entries filtered by team + date window. Replaces readEntriesWindow_.
 */
async function readEntriesWindow(startISO, endISO, options = {}) {
  const teamFilter = options.team || null;
  const result = await readEntries({
    team: teamFilter,
    startISO: startISO || undefined,
    endISO: endISO || undefined,
  });

  if (options.includeRoster) {
    result.roster = buildRosterFromRows(result.rows);
  }

  return result;
}

/**
 * Build a roster Map from entry rows (same logic as buildIndices_.roster).
 * Key: "TEAM_UP||personKey", Value: { name, email, team, startDate }
 */
function buildRosterFromRows(rows) {
  const roster = new Map();
  for (const r of rows) {
    const tUp = String(r.team || '').toUpperCase();
    const pKey = personKey_(r.name, r.email);
    const rKey = tUp + '||' + pKey;
    const existing = roster.get(rKey);
    if (!existing) {
      roster.set(rKey, {
        name: r.name,
        email: r.email,
        team: r.team,
        startDate: r.startDate || null,
      });
    } else if (r.startDate && (!existing.startDate || r.startDate.getTime() < existing.startDate.getTime())) {
      existing.startDate = r.startDate;
    }
  }
  return roster;
}

/**
 * Get the latest entry date without loading all docs (single-doc query).
 */
async function readLastEntryDate() {
  const snap = await db().collection(COL_ENTRIES)
    .orderBy('dateISO', 'desc')
    .limit(1)
    .get();
  if (snap.empty) return null;
  const d = snap.docs[0].data();
  return d.dateISO ? safeFromISO_(d.dateISO) : null;
}

module.exports = {
  readEntries,
  readEntriesWindow,
  buildRosterFromRows,
  readLastEntryDate,
};
