'use strict';

const { DateTime } = require('luxon');
const {
  TZ, TEAMS_ALLOWED, ANCHOR_START_ISO, TEAMS_UP_SET,
} = require('../config');
const {
  iso_, dateOnly_, safeFromISO_, addDays_, isMonToFri_, personKey_,
  minutesToHHMMSS_, minutesToHHMM_, normalizeTeam_,
} = require('./utils');
const { readEntries, readEntriesWindow, buildRosterFromRows, readLastEntryDate } = require('../db/entries');
const { readOverrides } = require('../db/overrides');
const { readJustifications, resolveFlagInfo } = require('../db/justifications');
const { readSchedules, thresholdFor } = require('../db/schedules');
const { readWFH, wfhNoteFor } = require('../db/wfh');

// ── Helpers ──

function resolveSpecial(dateISO, teamUp, pKey, dayStatusMap, overridesMaps) {
  if (pKey && overridesMaps.byPerson.has(dateISO)) {
    const mp = overridesMaps.byPerson.get(dateISO);
    if (mp.has(pKey)) return mp.get(pKey);
  }
  if (teamUp && overridesMaps.byTeam.has(dateISO)) {
    const mt = overridesMaps.byTeam.get(dateISO);
    if (mt.has(teamUp)) return mt.get(teamUp);
  }
  if (overridesMaps.global.has(dateISO)) return overridesMaps.global.get(dateISO);
  if (dayStatusMap && dayStatusMap.has(dateISO)) return dayStatusMap.get(dateISO);
  return null;
}

function rangeMonToFri(start) {
  return [0, 1, 2, 3, 4].map(n => addDays_(start, n));
}

function computeLastDate(lastEntryDate, over, sched) {
  const anchor = safeFromISO_(ANCHOR_START_ISO);
  let last = anchor ? anchor.getTime() : Date.now();
  if (lastEntryDate) last = Math.max(last, lastEntryDate.getTime());

  const allDates = new Set([
    ...Array.from(over.global.keys()),
    ...Array.from(over.byTeam.keys()),
    ...Array.from(over.byPerson.keys()),
  ]);
  if (allDates.size) {
    const mx = [...allDates].map(k => { const d = safeFromISO_(k); return d ? d.getTime() : 0; }).reduce((a, b) => Math.max(a, b), last);
    last = Math.max(last, mx);
  }
  sched.byTeam.forEach(arr => arr.forEach(r => { last = Math.max(last, r.from.getTime()); }));
  sched.byPerson.forEach(arr => arr.forEach(r => { last = Math.max(last, r.from.getTime()); }));

  // Extend to Friday of the week containing the last data point (not current week)
  const lastDate = dateOnly_(new Date(last));
  const dt = DateTime.fromJSDate(lastDate, { zone: TZ });
  const wd = dt.weekday;
  const fri = addDays_(lastDate, 5 - wd);
  last = Math.max(last, fri.getTime());

  return new Date(last);
}

function normalizeWeekISO(sISO, weeks) {
  const d = safeFromISO_(sISO);
  if (d) {
    const dt = DateTime.fromJSDate(d, { zone: TZ });
    const monday = addDays_(d, -(dt.weekday - 1));
    return iso_(monday);
  }
  if (weeks && weeks.length) return weeks[weeks.length - 1].startISO;
  const anchor = safeFromISO_(ANCHOR_START_ISO);
  return anchor ? iso_(anchor) : iso_(new Date());
}

// ── Exported functions ──

/**
 * Compute the list of available weeks from anchor to last data date.
 */
async function computeWeeks() {
  const [lastEntryDate, over, sched] = await Promise.all([
    readLastEntryDate(),
    readOverrides(),
    readSchedules(),
  ]);

  const anchorRaw = safeFromISO_(ANCHOR_START_ISO) || dateOnly_(new Date());
  const anchor = dateOnly_(anchorRaw);
  const last = computeLastDate(lastEntryDate, over, sched);

  // First Monday on or after anchor
  const dt = DateTime.fromJSDate(anchor, { zone: TZ });
  const u = dt.weekday;
  const deltaToMonday = (8 - u) % 7;
  const firstMonday = addDays_(anchor, deltaToMonday);

  const weeks = [];
  let start = firstMonday;
  while (start.getTime() <= last.getTime()) {
    const end = addDays_(start, 4);
    const startDT = DateTime.fromJSDate(start, { zone: TZ });
    const endDT = DateTime.fromJSDate(end, { zone: TZ });
    weeks.push({
      startISO: iso_(start),
      endISO: iso_(end),
      label: startDT.toFormat('MMM d') + ' \u2013 ' + endDT.toFormat('MMM d, yyyy'),
    });
    start = addDays_(start, 7);
  }

  return weeks;
}

/**
 * Compute week data for all teams (late/absent per team).
 * @param {string} startISO
 * @param {Array} [precomputedWeeks] - pass weeks to avoid redundant full-collection read
 */
async function computeWeekTeam(startISO, precomputedWeeks) {
  const weeks = precomputedWeeks || await computeWeeks();
  startISO = normalizeWeekISO(startISO, weeks);

  const weekDays = rangeMonToFri(safeFromISO_(startISO));
  const weekEnd = weekDays[weekDays.length - 1];
  const weekEndISO = iso_(weekEnd);

  // Load all data in parallel
  const [slice, overrides, flags, sched, wfh] = await Promise.all([
    readEntriesWindow(startISO, weekEndISO, { includeRoster: true }),
    readOverrides(),
    readJustifications(),
    readSchedules(),
    readWFH(),
  ]);

  const dayStatusMap = slice.dayStatusMap || new Map();
  let roster = slice.roster;
  if (!roster || !roster.size) {
    const full = await readEntries();
    roster = buildRosterFromRows(full.rows);
  }
  const marks = buildMarksIndex(slice.rows || []);
  const rosterByPersonKey = new Map();
  roster.forEach(detail => {
    rosterByPersonKey.set(personKey_(detail.name, detail.email), detail);
  });

  // Determine last date with actual data — use global last, not just this week's slice
  const sliceRows = slice.rows || [];
  let dataLast = null;
  if (sliceRows.length) {
    dataLast = new Date(sliceRows.reduce((mx, r) => Math.max(mx, r.date ? r.date.getTime() : 0), 0));
  } else {
    // No entries this week — cap at the week's start so no absences are generated
    dataLast = safeFromISO_(startISO);
    if (dataLast) dataLast = addDays_(dataLast, -1);
  }

  const byTeam = {};
  const specialsTeam = {};
  const schedulesTeam = {};
  TEAMS_ALLOWED.forEach(t => { byTeam[t] = []; specialsTeam[t] = []; schedulesTeam[t] = []; });
  const infobars = [];
  const infobarSet = new Set();
  function pushInfobar(text) { if (text && !infobarSet.has(text)) { infobarSet.add(text); infobars.push(text); } }

  // Specials chips
  TEAMS_ALLOWED.forEach(team => {
    const tUp = team.toUpperCase();
    weekDays.forEach(d => {
      const dISO = iso_(d);
      const st = resolveSpecial(dISO, tUp, null, dayStatusMap, overrides);
      if (st) specialsTeam[team].push({ date: dISO, status: String(st) });
    });
  });

  // Schedule chips
  TEAMS_ALLOWED.forEach(team => {
    const tUp = team.toUpperCase();
    const arr = sched.byTeam.get(tUp) || [];
    arr.forEach(r => {
      const isoR = iso_(r.from);
      if (isoR >= startISO && isoR <= iso_(weekDays[4])) {
        const timeLabel = minutesToHHMM_(r.startMin);
        schedulesTeam[team].push({ date: isoR, status: `Horario equipo ${timeLabel} (+${r.grace})` });
        const startDT = DateTime.fromJSDate(r.from, { zone: TZ });
        pushInfobar(`${startDT.toFormat('MMM d')} \u00b7 ${team}: nuevo horario ${timeLabel} (+${r.grace} min)`);
      }
    });
  });

  // Person schedule chips within the week
  sched.byPerson.forEach((rules, pKey) => {
    const detail = rosterByPersonKey.get(pKey);
    if (!detail) return;
    const teamLabel = normalizeTeam_(detail.team) || detail.team;
    if (!teamLabel) return;
    const teamOut = TEAMS_ALLOWED.find(t => t.toUpperCase() === String(teamLabel).toUpperCase());
    if (!teamOut) return;
    rules.forEach(rule => {
      const timeLabel = minutesToHHMM_(rule.startMin);
      const statusTxt = `${detail.name || detail.email}: ${timeLabel} (+${rule.grace})`;
      if (rule.weeks && rule.weeks.includes(startISO)) {
        schedulesTeam[teamOut].push({ date: rule.fromISO, status: `Schedule ${statusTxt}` });
        const startDT = DateTime.fromJSDate(rule.from, { zone: TZ });
        pushInfobar(`${startDT.toFormat('MMM d')} \u00b7 ${statusTxt}`);
      }
    });
  });

  // Late/Absent per team
  roster.forEach(p => {
    const teamLabel = normalizeTeam_(p.team);
    const tUp = teamLabel.toUpperCase();
    weekDays.forEach(d => {
      if (dataLast && d.getTime() > dataLast.getTime()) return;
      const dISO = iso_(d);
      const pKey = personKey_(p.name, p.email);
      const spec = resolveSpecial(dISO, tUp, pKey, dayStatusMap, overrides);
      if (spec) return;
      const wfhNote = wfhNoteFor(wfh, tUp, pKey, d);
      if (wfhNote) return;
      if (p.startDate && p.startDate > d) return;

      const mk = tUp + '||' + pKey + '||' + dISO;
      const minutes = marks.has(mk) ? marks.get(mk) : null;
      const thr = thresholdFor(sched, tUp, pKey, d);
      const flagInfo = resolveFlagInfo(flags.get(mk));
      const flag = flagInfo.flag;

      if (minutes == null) {
        byTeam[teamLabel].push({ date: dISO, name: p.name, email: p.email, status: 'Absent', arrival: '\u2014', flag, flagDetail: flagInfo });
      } else if (minutes > thr) {
        byTeam[teamLabel].push({ date: dISO, name: p.name, email: p.email, status: 'Late', arrival: minutesToHHMMSS_(minutes), flag, flagDetail: flagInfo });
      }
    });
  });

  // Sort
  TEAMS_ALLOWED.forEach(t => {
    byTeam[t].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name));
  });

  return {
    startISO,
    endISO: weekEndISO,
    teams: byTeam,
    specialsTeam,
    schedulesTeam,
    infobars,
  };
}

// Helper: build marks index from rows
function buildMarksIndex(rows) {
  const marks = new Map();
  for (const r of rows) {
    if (!r || !r.date) continue;
    const teamUp = String(r.team || '').toUpperCase();
    if (!TEAMS_UP_SET.has(teamUp)) continue;
    const pKey = personKey_(r.name, r.email);
    const dateISO = iso_(r.date);
    const mk = teamUp + '||' + pKey + '||' + dateISO;
    if (r.minutes == null || isNaN(r.minutes)) continue;
    const minutes = Number(r.minutes);
    if (!marks.has(mk) || minutes < marks.get(mk)) marks.set(mk, minutes);
  }
  return marks;
}

module.exports = {
  computeWeeks,
  computeWeekTeam,
  resolveSpecial,
  computeLastDate,
  normalizeWeekISO,
  buildMarksIndex,
};
