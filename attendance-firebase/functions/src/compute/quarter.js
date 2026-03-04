'use strict';

const { DateTime } = require('luxon');
const {
  TZ, TEAMS_ALLOWED, ANCHOR_START_ISO, Q_ANCHOR_ISO, QUARTER_CYCLE,
  QUARTER_EXPECT_FROM_START, MIN_DAYS_Q,
} = require('../config');
const {
  iso_, dateOnly_, safeFromISO_, addDays_, addMonths_, isMonToFri_,
  personKey_, normalizeTeam_, emptyMetrics_,
} = require('./utils');
const { resolveSpecial, buildMarksIndex } = require('./week');
const { readEntries, buildRosterFromRows, readLastEntryDate } = require('../db/entries');
const { readOverrides } = require('../db/overrides');
const { readJustifications, resolveFlagInfo } = require('../db/justifications');
const { readSchedules, thresholdFor } = require('../db/schedules');
const { readWFH, wfhNoteFor } = require('../db/wfh');

// ── Quarter helpers ──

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

function anchorQ1() {
  return safeFromISO_(Q_ANCHOR_ISO) || new Date(Date.UTC(new Date().getUTCFullYear(), 1, 1, 12, 0, 0, 0));
}

function quarterWindowForDate(d) {
  const anchor = anchorQ1();
  let start = dateOnly_(anchor);
  let k = 0;
  while (addMonths_(start, 3).getTime() <= d.getTime()) {
    start = addMonths_(start, 3);
    k++;
  }
  const endExclusive = addMonths_(start, 3);
  const end = addDays_(endExclusive, -1);
  const qi = (k % 4 + 4) % 4;
  const meta = QUARTER_CYCLE[qi] || QUARTER_CYCLE[0];
  return { name: meta.name, index: qi, span: meta.span, start, end, startISO: iso_(start), endISO: iso_(end) };
}

// ── Exported functions ──

/**
 * Get the list of available quarters from anchor to last data date.
 */
async function getQuarterList() {
  const lastEntryDate = await readLastEntryDate();

  if (!lastEntryDate) {
    const q0 = quarterWindowForDate(dateOnly_(new Date()));
    const endDT = DateTime.fromJSDate(q0.end, { zone: TZ });
    return [{ name: q0.name, startISO: q0.startISO, endISO: q0.endISO, label: `${q0.name} ${q0.span} ${endDT.toFormat('yyyy')}` }];
  }

  const lastDate = lastEntryDate;
  let cur = anchorQ1();
  const out = [];
  while (cur.getTime() <= lastDate.getTime()) {
    const q = quarterWindowForDate(cur);
    const endDT = DateTime.fromJSDate(q.end, { zone: TZ });
    out.push({ name: q.name, startISO: q.startISO, endISO: q.endISO, label: `${q.name} ${q.span} ${endDT.toFormat('yyyy')}` });
    cur = addMonths_(cur, 3);
  }
  return out;
}

/**
 * Compute quarterly metrics for a single person.
 */
function computePersonQuarterlyMetrics(teamLabel, person, rows, dayStatusMap, overrides, flagMap, marks, sched, wfh) {
  const tUp = teamLabel.toUpperCase();
  const effectiveStart = person.startDate || inferPersonStartDate(rows, person);
  const startAnchor = effectiveStart || (safeFromISO_(ANCHOR_START_ISO) || dateOnly_(new Date()));
  let lastDate = null;
  if (rows && rows.length) {
    lastDate = new Date(rows.reduce((m, r) => Math.max(m, r.date ? r.date.getTime() : m), 0));
  } else {
    lastDate = addDays_(startAnchor, -1);
  }

  const agg = new Map();
  const cycleStart = QUARTER_EXPECT_FROM_START ? startAnchor : (safeFromISO_(ANCHOR_START_ISO) || startAnchor);
  let d = dateOnly_(cycleStart);

  while (d.getTime() <= lastDate.getTime()) {
    if (isMonToFri_(d)) {
      const q = quarterWindowForDate(d);
      if (!agg.has(q.startISO)) {
        agg.set(q.startISO, { name: q.name, startISO: q.startISO, endISO: q.endISO, span: q.span, expected: 0, present: 0, ontime: 0, late: 0, absent: 0, justifiedLate: 0 });
      }
      const b = agg.get(q.startISO);
      const dISO = iso_(d);
      const pKey = personKey_(person.name, person.email);
      const spec = resolveSpecial(dISO, tUp, pKey, dayStatusMap, overrides);

      if (!spec) {
        const wfhNote = wfhNoteFor(wfh, tUp, pKey, d);
        if (wfhNote) { d = addDays_(d, 1); continue; }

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
            b.expected++; b.present++;
            if (minutes > thr) {
              if (flag === 'justified') b.justifiedLate++;
              else b.late++;
            } else { b.ontime++; }
          }
        }
      }
    }
    d = addDays_(d, 1);
  }

  const out = [];
  agg.forEach((v, k) => {
    const denom = Math.max(0, v.present - v.justifiedLate);
    const pct = (n, d) => d > 0 ? Math.round((n / d) * 1000) / 10 : null;
    const attendance_pct = v.expected >= MIN_DAYS_Q ? pct(v.present, v.expected) : null;
    const compliance_pct = v.expected >= MIN_DAYS_Q ? pct(v.ontime, denom) : null;
    const total_pct = (attendance_pct != null && compliance_pct != null) ? Math.round((attendance_pct * compliance_pct) / 100 * 10) / 10 : null;
    out.push({
      quarter: v.name, startISO: k, endISO: v.endISO, span: v.span,
      expected: v.expected, present: v.present, ontime: v.ontime,
      late: v.late, absent: v.absent, justifiedLate: v.justifiedLate,
      attendance_pct, compliance_pct, total_pct,
    });
  });
  out.sort((a, b) => a.startISO < b.startISO ? -1 : a.startISO > b.startISO ? 1 : 0);
  return out;
}

/**
 * Get a person's quarterly metrics.
 */
async function getPersonQuarterly(team, personKeyOrEmail) {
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
    return { person: null, quarters: [] };
  }

  const quarters = computePersonQuarterlyMetrics(teamLabel, person, entries.rows, entries.dayStatusMap, overrides, flagMap, marks, sched, wfh);
  return { person: { name: person.name, email: person.email, team: teamLabel }, quarters };
}

/**
 * Get team quarter summary (all team members' metrics for a quarter).
 */
async function getTeamQuarterSummary(team, quarterStartISO) {
  const teamLabel = normalizeTeam_(team);
  const tUp = teamLabel.toUpperCase();
  const qs = safeFromISO_(quarterStartISO);
  if (!qs) throw new Error('quarterStartISO invalido');
  const qwin = quarterWindowForDate(qs);

  const [entries, overrides, flagMap, sched, wfh] = await Promise.all([
    readEntries({ team: teamLabel }),
    readOverrides(),
    readJustifications(),
    readSchedules(),
    readWFH(),
  ]);

  const roster = buildRosterFromRows(entries.rows);
  const marks = buildMarksIndex(entries.rows);
  const rows = entries.rows || [];
  const dataLast = rows.length ? new Date(rows.reduce((mx, r) => Math.max(mx, r.date ? r.date.getTime() : mx), 0)) : addDays_(qs, -1);
  const qEnd = new Date(Math.min(qwin.end.getTime(), dataLast.getTime()));

  const people = [];
  roster.forEach(p => {
    if (String(p.team || '').toUpperCase() !== tUp) return;
    const effectiveStart = p.startDate || inferPersonStartDate(rows, p);
    let startP = QUARTER_EXPECT_FROM_START ? (effectiveStart || qs) : qs;
    if (startP.getTime() > qEnd.getTime()) return;
    let d = dateOnly_(startP.getTime() < qs.getTime() ? qs : startP);
    const A = { expected: 0, present: 0, ontime: 0, late: 0, absent: 0, justifiedLate: 0 };
    const pKey = personKey_(p.name, p.email);

    while (d.getTime() <= qEnd.getTime()) {
      if (isMonToFri_(d)) {
        const dISO = iso_(d);
        const spec = resolveSpecial(dISO, tUp, pKey, entries.dayStatusMap, overrides);
        if (!spec) {
          const wfhNote = wfhNoteFor(wfh, tUp, pKey, d);
          if (wfhNote) { d = addDays_(d, 1); continue; }
          const mk = tUp + '||' + pKey + '||' + dISO;
          const minutes = marks.has(mk) ? marks.get(mk) : null;
          const flag = resolveFlagInfo(flagMap.get(mk)).flag;
          const thr = thresholdFor(sched, tUp, pKey, d);
          if (minutes == null) {
            if (flag === 'bad') { /* excluded */ }
            else if (flag === 'justified') { /* excluded */ }
            else { A.expected++; A.absent++; }
          } else {
            if (flag === 'bad') { /* excluded */ }
            else {
              A.expected++; A.present++;
              if (minutes > thr) {
                if (flag === 'justified') A.justifiedLate++;
                else A.late++;
              } else { A.ontime++; }
            }
          }
        }
      }
      d = addDays_(d, 1);
    }

    const denom = Math.max(0, A.present - A.justifiedLate);
    const pct = (n, d) => d > 0 ? Math.round((n / d) * 1000) / 10 : null;
    const attendance_pct = A.expected >= MIN_DAYS_Q ? pct(A.present, A.expected) : null;
    const compliance_pct = A.expected >= MIN_DAYS_Q ? pct(A.ontime, denom) : null;
    const total_pct = (attendance_pct != null && compliance_pct != null) ? Math.round((attendance_pct * compliance_pct) / 100 * 10) / 10 : null;
    people.push({
      name: p.name, email: p.email,
      expected: A.expected, present: A.present, ontime: A.ontime,
      late: A.late, absent: A.absent, justifiedLate: A.justifiedLate,
      attendance_pct, compliance_pct, total_pct,
    });
  });

  // Team aggregate
  const sum = people.reduce((s, x) => ({
    expected: s.expected + x.expected, present: s.present + x.present,
    ontime: s.ontime + x.ontime, late: s.late + x.late,
    absent: s.absent + x.absent, justifiedLate: s.justifiedLate + x.justifiedLate,
  }), { expected: 0, present: 0, ontime: 0, late: 0, absent: 0, justifiedLate: 0 });

  const denomT = Math.max(0, sum.present - sum.justifiedLate);
  const pct = (n, d) => d > 0 ? Math.round((n / d) * 1000) / 10 : null;
  const attendance_pct = sum.expected >= MIN_DAYS_Q ? pct(sum.present, sum.expected) : null;
  const compliance_pct = sum.expected >= MIN_DAYS_Q ? pct(sum.ontime, denomT) : null;
  const total_pct = (attendance_pct != null && compliance_pct != null) ? Math.round((attendance_pct * compliance_pct) / 100 * 10) / 10 : null;

  // Sort by total desc
  people.sort((a, b) => {
    const ta = a.total_pct == null ? -1 : a.total_pct;
    const tb = b.total_pct == null ? -1 : b.total_pct;
    if (ta < tb) return 1;
    if (ta > tb) return -1;
    return a.name.localeCompare(b.name);
  });

  const endDT = DateTime.fromJSDate(qwin.end, { zone: TZ });

  return {
    team: teamLabel,
    quarter: {
      name: qwin.name, startISO: qwin.startISO, endISO: qwin.endISO,
      label: `${qwin.name} ${qwin.span} ${endDT.toFormat('yyyy')}`,
    },
    people,
    aggregate: {
      expected: sum.expected, present: sum.present, ontime: sum.ontime,
      late: sum.late, absent: sum.absent, justifiedLate: sum.justifiedLate,
      attendance_pct, compliance_pct, total_pct,
    },
  };
}

module.exports = {
  quarterWindowForDate,
  getQuarterList,
  getPersonQuarterly,
  getTeamQuarterSummary,
  computePersonQuarterlyMetrics,
};
