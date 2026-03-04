'use strict';

const {
  TZ, TEAMS_ALLOWED, TEAMS_UP_SET, ANCHOR_START_ISO,
} = require('../config');
const {
  iso_, dateOnly_, safeFromISO_, addDays_, isMonToFri_, ym_,
  personKey_, minutesToHHMMSS_, minutesToHHMM_, normalizeTeam_, emptyMetrics_,
} = require('./utils');
const { resolveSpecial, buildMarksIndex } = require('./week');
const { readEntries, buildRosterFromRows } = require('../db/entries');
const { readOverrides } = require('../db/overrides');
const { readJustifications, resolveFlagInfo } = require('../db/justifications');
const { readSchedules, thresholdFor } = require('../db/schedules');
const { readWFH, wfhNoteFor, wfhSerializeRules } = require('../db/wfh');

// ── Helpers ──

function inferPersonStartDate(rows, person) {
  const targetEmail = String(person && person.email ? person.email : '').trim().toLowerCase();
  const targetName = String(person && person.name ? person.name : '').trim().toLowerCase();
  let minDate = null;

  (rows || []).forEach(r => {
    if (!r || !r.date) return;
    const rowEmail = String(r.email || '').trim().toLowerCase();
    const rowName = String(r.name || '').trim().toLowerCase();
    const isSame = targetEmail ? (rowEmail === targetEmail) : (!!targetName && rowName === targetName);
    if (!isSame) return;
    if (!minDate || r.date.getTime() < minDate.getTime()) {
      minDate = r.date;
    }
  });

  return minDate ? dateOnly_(minDate) : null;
}

function computeLastDateAndStart(rows, overrides, sched, startDate) {
  const startAnchor = startDate || (safeFromISO_(ANCHOR_START_ISO) || dateOnly_(new Date()));
  let lastDate = null;
  if (rows && rows.length) {
    const mx = rows.reduce((m, r) => Math.max(m, r.date ? r.date.getTime() : m), 0);
    lastDate = new Date(mx);
  } else {
    lastDate = addDays_(startAnchor, -1);
  }
  return { lastDate, startAnchor };
}

// ── Metric computations ──

function computePersonOverall(teamLabel, person, rows, dayStatusMap, overrides, flagMap, marks, sched, wfh) {
  const tUp = teamLabel.toUpperCase();
  const effectiveStart = person.startDate || inferPersonStartDate(rows, person);
  const { lastDate, startAnchor } = computeLastDateAndStart(rows, overrides, sched, effectiveStart);

  let expected = 0, present = 0, ontime = 0, late = 0, justifiedLate = 0;
  const excludedDays = [];
  let d = dateOnly_(startAnchor);
  const pKey = personKey_(person.name, person.email);

  while (d.getTime() <= lastDate.getTime()) {
    if (isMonToFri_(d)) {
      const dISO = iso_(d);
      const spec = resolveSpecial(dISO, tUp, pKey, dayStatusMap, overrides);
      if (spec) {
        excludedDays.push({ date: dISO, label: String(spec), kind: 'special' });
      } else {
        const wfhNote = wfhNoteFor(wfh, tUp, pKey, d);
        if (wfhNote) {
          excludedDays.push({ date: dISO, label: String(wfhNote), kind: 'wfh' });
          d = addDays_(d, 1);
          continue;
        }
        const mk = tUp + '||' + pKey + '||' + dISO;
        const minutes = marks.has(mk) ? marks.get(mk) : null;
        const flag = resolveFlagInfo(flagMap.get(mk)).flag;
        const thr = thresholdFor(sched, tUp, pKey, d);

        if (minutes == null) {
          if (flag === 'bad') excludedDays.push({ date: dISO, label: 'Bad Data', kind: 'bad' });
          else if (flag === 'justified') excludedDays.push({ date: dISO, label: 'Justificado', kind: 'justified' });
          else expected++;
        } else {
          if (flag === 'bad') {
            excludedDays.push({ date: dISO, label: 'Bad Data', kind: 'bad' });
          } else {
            expected++;
            present++;
            if (minutes > thr) {
              if (flag === 'justified') justifiedLate++;
              else late++;
            } else {
              ontime++;
            }
          }
        }
      }
    }
    d = addDays_(d, 1);
  }

  const denomComp = Math.max(0, present - justifiedLate);
  const pct = (num, den) => den > 0 ? Math.round((num / den) * 1000) / 10 : null;
  const attendance_pct = pct(present, expected);
  const compliance_pct = pct(ontime, denomComp);
  const total_pct = (attendance_pct != null && compliance_pct != null) ? Math.round((attendance_pct * compliance_pct) / 100 * 10) / 10 : null;
  const absent = expected - present;

  return {
    expected, present, ontime, late, absent,
    attendance_pct, compliance_pct, total_pct,
    sinceISO: iso_(startAnchor), toISO: iso_(lastDate),
    excludedDays, justifiedLate,
  };
}

function computePersonMonthly(teamLabel, person, rows, dayStatusMap, overrides, flagMap, marks, sched, wfh) {
  const tUp = teamLabel.toUpperCase();
  const effectiveStart = person.startDate || inferPersonStartDate(rows, person);
  const { lastDate, startAnchor } = computeLastDateAndStart(rows, overrides, sched, effectiveStart);
  const agg = new Map();

  function bucket(ym) {
    if (!agg.has(ym)) agg.set(ym, { expected: 0, present: 0, ontime: 0, late: 0, absent: 0, justifiedLate: 0 });
    return agg.get(ym);
  }

  let d = dateOnly_(startAnchor);
  const pKey = personKey_(person.name, person.email);
  while (d.getTime() <= lastDate.getTime()) {
    if (isMonToFri_(d)) {
      const dISO = iso_(d);
      const ymKey = ym_(d);
      const b = bucket(ymKey);
      const spec = resolveSpecial(dISO, tUp, pKey, dayStatusMap, overrides);
      if (!spec) {
        const wfhNote = wfhNoteFor(wfh, tUp, pKey, d);
        if (wfhNote) {
          d = addDays_(d, 1);
          continue;
        }
        const mk = tUp + '||' + pKey + '||' + dISO;
        const minutes = marks.has(mk) ? marks.get(mk) : null;
        const flag = resolveFlagInfo(flagMap.get(mk)).flag;
        const thr = thresholdFor(sched, tUp, pKey, d);

        if (minutes == null) {
          if (flag === 'bad') { /* excluded */ }
          else if (flag === 'justified') { /* excluded */ }
          else { b.expected++; b.absent++; }
        } else {
          if (flag === 'bad') { /* excluded */ }
          else {
            b.expected++;
            b.present++;
            if (minutes > thr) {
              if (flag === 'justified') b.justifiedLate++;
              else b.late++;
            } else {
              b.ontime++;
            }
          }
        }
      }
    }
    d = addDays_(d, 1);
  }

  const out = [];
  agg.forEach((v, k) => {
    const denomComp = Math.max(0, v.present - v.justifiedLate);
    const pct = (num, den) => den > 0 ? Math.round((num / den) * 1000) / 10 : null;
    const attendance_pct = pct(v.present, v.expected);
    const compliance_pct = pct(v.ontime, denomComp);
    const total_pct = (attendance_pct != null && compliance_pct != null) ? Math.round((attendance_pct * compliance_pct) / 100 * 10) / 10 : null;
    out.push({
      month: k, attendance_pct, compliance_pct, total_pct,
      expected: v.expected, present: v.present, ontime: v.ontime,
      late: v.late, absent: v.absent, justifiedLate: v.justifiedLate,
    });
  });
  out.sort((a, b) => a.month < b.month ? -1 : a.month > b.month ? 1 : 0);
  return out;
}

// ── Main person endpoint ──

/**
 * Compute full person data (replaces computePersonAll_ from main.js:3269).
 */
async function computePersonAll(team, personKeyOrEmail) {
  const teamLabel = normalizeTeam_(team);
  const tUp = teamLabel.toUpperCase();

  const [entries, overrides, flagMap, sched, wfh] = await Promise.all([
    readEntries({ team: teamLabel }),
    readOverrides(),
    readJustifications(),
    readSchedules(),
    readWFH(),
  ]);

  const roster = buildRosterFromRows(entries.rows);
  const marks = buildMarksIndex(entries.rows);

  const targetKey = tUp + '||' + String(personKeyOrEmail).toLowerCase();
  const person = roster.get(targetKey);
  if (!person) {
    return {
      period: 'all', rows: [], metricsAll: emptyMetrics_(), metricsMonths: [],
      person: null, scheduleChips: [], wfhPersonRules: [], wfhTeamRules: [],
      error: 'Person not found in roster',
    };
  }

  const effectiveStart = person.startDate || inferPersonStartDate(entries.rows, person);
  const { lastDate, startAnchor } = computeLastDateAndStart(entries.rows, overrides, sched, effectiveStart);
  const outRows = [];
  const pKey = personKey_(person.name, person.email);

  let d = dateOnly_(startAnchor);
  while (d.getTime() <= lastDate.getTime()) {
    if (isMonToFri_(d)) {
      const dISO = iso_(d);
      const spec = resolveSpecial(dISO, tUp, pKey, entries.dayStatusMap, overrides);
      const mk = tUp + '||' + pKey + '||' + dISO;
      const minutes = marks.has(mk) ? marks.get(mk) : null;
      const thr = thresholdFor(sched, tUp, pKey, d);
      const flagInfo = resolveFlagInfo(flagMap.get(mk));
      const flag = flagInfo.flag;

      if (spec) {
        outRows.push({ date: dISO, name: person.name, email: person.email, status: 'Special', arrival: '\u2014', flag: 'none', note: String(spec), flagDetail: null });
      } else {
        const wfhNote = wfhNoteFor(wfh, tUp, pKey, d);
        if (wfhNote) {
          outRows.push({ date: dISO, name: person.name, email: person.email, status: 'Special', arrival: '\u2014', flag: 'none', note: String(wfhNote), flagDetail: null });
        } else if (minutes == null) {
          if (flag === 'bad') {
            outRows.push({ date: dISO, name: person.name, email: person.email, status: 'ExcludedBad', arrival: '\u2014', flag: 'bad', note: 'Bad Data', flagDetail: flagInfo });
          } else if (flag === 'justified') {
            outRows.push({ date: dISO, name: person.name, email: person.email, status: 'ExcludedJustified', arrival: '\u2014', flag: 'justified', note: 'Justificado', flagDetail: flagInfo });
          } else {
            outRows.push({ date: dISO, name: person.name, email: person.email, status: 'Absent', arrival: '\u2014', flag, flagDetail: flagInfo });
          }
        } else {
          if (flag === 'bad') {
            outRows.push({ date: dISO, name: person.name, email: person.email, status: 'ExcludedBad', arrival: minutesToHHMMSS_(minutes), flag: 'bad', note: 'Bad Data', flagDetail: flagInfo });
          } else if (minutes > thr) {
            const st = flag === 'justified' ? 'LateJustified' : 'Late';
            outRows.push({ date: dISO, name: person.name, email: person.email, status: st, arrival: minutesToHHMMSS_(minutes), flag, flagDetail: flagInfo });
          } else {
            outRows.push({ date: dISO, name: person.name, email: person.email, status: 'OnTime', arrival: minutesToHHMMSS_(minutes), flag, flagDetail: flagInfo });
          }
        }
      }
    }
    d = addDays_(d, 1);
  }

  // Descending order (most recent first)
  outRows.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);

  // Schedule chips
  const scheduleChips = [];
  if (sched.byPerson.has(pKey)) {
    sched.byPerson.get(pKey).forEach(r => scheduleChips.push({ date: r.fromISO, status: `${minutesToHHMM_(r.startMin)} (+${r.grace})` }));
  }
  if (sched.byTeam.has(tUp)) {
    sched.byTeam.get(tUp).forEach(r => scheduleChips.push({ date: r.fromISO, status: `Team schedule ${minutesToHHMM_(r.startMin)} (+${r.grace})` }));
  }

  // WFH rules for display
  const wfhPersonRules = (wfh.byPerson && wfh.byPerson.has(pKey)) ? wfhSerializeRules(wfh.byPerson.get(pKey)) : [];
  const wfhTeamRules = (wfh.byTeam && wfh.byTeam.has(tUp)) ? wfhSerializeRules(wfh.byTeam.get(tUp)) : [];

  // Metrics
  const metricsAll = computePersonOverall(teamLabel, person, entries.rows, entries.dayStatusMap, overrides, flagMap, marks, sched, wfh);
  const metricsMonths = computePersonMonthly(teamLabel, person, entries.rows, entries.dayStatusMap, overrides, flagMap, marks, sched, wfh);

  return {
    period: 'all',
    rows: outRows,
    metricsAll,
    metricsMonths,
    person: { name: person.name, email: person.email, team: teamLabel },
    scheduleChips,
    wfhPersonRules,
    wfhTeamRules,
  };
}

/**
 * Get the team roster (distinct persons).
 */
async function getTeamRoster(team) {
  const teamLabel = normalizeTeam_(team);
  const tUp = teamLabel.toUpperCase();

  const entries = await readEntries({ team: teamLabel });
  const roster = buildRosterFromRows(entries.rows);
  const list = [];

  roster.forEach(info => {
    if (!info || String(info.team || '').toUpperCase() !== tUp) return;
    list.push({ key: personKey_(info.name, info.email), name: info.name, email: info.email });
  });

  list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  return list;
}

module.exports = {
  computePersonAll,
  computePersonOverall,
  computePersonMonthly,
  computeLastDateAndStart,
  getTeamRoster,
};
