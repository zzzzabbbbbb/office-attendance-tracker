'use strict';

const admin = require('firebase-admin');
const { DateTime } = require('luxon');
const { COL_WFH, TZ } = require('../config');
const { personKey_, safeFromISO_, iso_ } = require('../compute/utils');
const { cached, invalidate } = require('./cache');

const db = () => admin.firestore();

/**
 * Parse a WFH day-of-week token (supports English/Spanish, numbers, ranges).
 */
function _dowFromToken(token) {
  const t = String(token || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!t) return null;
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n >= 1 && n <= 7 ? n : null;
  }
  const map = {
    mon: 1, monday: 1, lun: 1, lunes: 1,
    tue: 2, tues: 2, tuesday: 2, mar: 2, martes: 2,
    wed: 3, weds: 3, wednesday: 3, mie: 3, miercoles: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4, jue: 4, jueves: 4,
    fri: 5, friday: 5, vie: 5, viernes: 5,
    sat: 6, saturday: 6, sab: 6, sabado: 6,
    sun: 7, sunday: 7, dom: 7, domingo: 7,
  };
  return map[t] || null;
}

/**
 * Parse flexible day-of-week text (e.g., "Mon,Wed,Fri", "1-5", "Lun,Mié").
 * Returns sorted array of day numbers (1=Mon, 7=Sun).
 */
function parseWFHDays(value) {
  const out = new Set();
  const raw = String(value || '').trim();
  if (!raw) return [];
  const normalized = raw.replace(/[\u2013\u2014]/g, '-');
  const parts = normalized.split(/[,;|]+/).map(s => s.trim()).filter(Boolean);
  const tokens = [];
  parts.forEach(p => tokens.push(...p.split(/\s+/).filter(Boolean)));
  for (const tok of tokens) {
    const t = String(tok).trim().replace(/[\u2013\u2014]/g, '-');
    if (t.includes('-')) {
      const seg = t.split('-').map(x => x.trim()).filter(Boolean);
      if (seg.length === 2) {
        const a = _dowFromToken(seg[0]);
        const b = _dowFromToken(seg[1]);
        if (a != null && b != null) {
          if (a <= b) { for (let d = a; d <= b; d++) out.add(d); }
          else { for (let d = a; d <= 7; d++) out.add(d); for (let d = 1; d <= b; d++) out.add(d); }
          continue;
        }
      }
    }
    const n = _dowFromToken(t);
    if (n != null) out.add(n);
  }
  return Array.from(out).sort((a, b) => a - b);
}

/**
 * Read all WFH rules from Firestore.
 * Returns { byPerson: Map<personKey, Array<rule>>, byTeam: Map<teamUP, Array<rule>> }
 */
function readWFH() {
  return cached('wfh', _readWFHUncached);
}

async function _readWFHUncached() {
  const out = { byPerson: new Map(), byTeam: new Map() };

  const snap = await db().collection(COL_WFH).get();

  snap.forEach(doc => {
    const d = doc.data();
    const email = d.email ? String(d.email).trim().toLowerCase() : '';
    const teamUp = d.team ? String(d.team).toUpperCase() : '';
    if (!email && !teamUp) return;

    const days = Array.isArray(d.days) ? d.days : parseWFHDays(d.days);
    if (!days.length) return;

    const from = d.effectiveFrom ? safeFromISO_(d.effectiveFrom) : null;
    const to = d.effectiveTo ? safeFromISO_(d.effectiveTo) : null;

    const rule = {
      from: from || null,
      to: to || null,
      days,
      note: d.note || 'WFH',
    };

    if (email) {
      const pKey = personKey_('', email);
      if (!out.byPerson.has(pKey)) out.byPerson.set(pKey, []);
      out.byPerson.get(pKey).push(rule);
    } else if (teamUp) {
      if (!out.byTeam.has(teamUp)) out.byTeam.set(teamUp, []);
      out.byTeam.get(teamUp).push(rule);
    }
  });

  // Sort by effective date
  const sortRules = arr => arr.sort((a, b) => {
    const ta = a.from ? a.from.getTime() : 0;
    const tb = b.from ? b.from.getTime() : 0;
    return ta - tb;
  });
  out.byPerson.forEach(sortRules);
  out.byTeam.forEach(sortRules);

  return out;
}

/**
 * Check if a specific date is a WFH day for a person/team.
 * Returns the WFH note string if yes, empty string if no.
 */
function wfhNoteFor(wfh, teamUp, pKey, dateObj) {
  if (!wfh || !dateObj) return '';
  const ms = dateObj.getTime();
  const dt = DateTime.fromJSDate(dateObj, { zone: TZ });
  const u = dt.weekday; // 1=Mon, 7=Sun

  function match(list) {
    if (!Array.isArray(list) || !list.length) return '';
    let note = '';
    for (const r of list) {
      if (!r) continue;
      const fromMs = r.from ? r.from.getTime() : -Infinity;
      const toMs = r.to ? r.to.getTime() : Infinity;
      if (ms < fromMs || ms > toMs) continue;
      if (Array.isArray(r.days) && r.days.indexOf(u) >= 0) {
        note = r.note || 'WFH';
      }
    }
    return note;
  }

  if (pKey && wfh.byPerson && wfh.byPerson.has(pKey)) {
    const n = match(wfh.byPerson.get(pKey));
    if (n) return n;
  }
  if (teamUp && wfh.byTeam && wfh.byTeam.has(teamUp)) {
    return match(wfh.byTeam.get(teamUp));
  }
  return '';
}

/**
 * Serialize WFH rules for UI display.
 */
function wfhSerializeRules(rules) {
  return (Array.isArray(rules) ? rules : []).map(r => ({
    fromISO: r.from ? iso_(r.from) : '',
    toISO: r.to ? iso_(r.to) : '',
    days: Array.isArray(r.days) ? r.days.slice() : [],
    note: r.note != null ? String(r.note).trim() : 'WFH',
  }));
}

/**
 * Set a WFH rule for a person. Writes to Firestore.
 */
async function setWFHRule({ team, email, daysText, fromISO, toISO, note }) {
  const teamLabel = String(team || '').trim();
  const tUp = teamLabel.toUpperCase();
  const emailLower = String(email || '').trim().toLowerCase();
  if (!tUp) throw new Error('Team invalido');
  if (!emailLower) throw new Error('Email requerido');

  const days = parseWFHDays(daysText);
  if (!days.length) throw new Error('No valid days specified');

  const from = fromISO ? safeFromISO_(String(fromISO).trim()) : null;
  const to = toISO ? safeFromISO_(String(toISO).trim()) : null;
  if (fromISO && !from) throw new Error('Effective From invalido (usa yyyy-mm-dd)');
  if (toISO && !to) throw new Error('Effective To invalido (usa yyyy-mm-dd)');
  if (from && to && from.getTime() > to.getTime()) throw new Error('Effective From debe ser <= Effective To');

  // Delete existing rules for this person before adding the new one
  const existing = await db().collection(COL_WFH)
    .where('email', '==', emailLower)
    .get();
  if (!existing.empty) {
    const batch = db().batch();
    existing.docs.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
  }

  await db().collection(COL_WFH).add({
    team: tUp,
    email: emailLower,
    effectiveFrom: from ? iso_(from) : null,
    effectiveTo: to ? iso_(to) : null,
    days,
    note: String(note || 'WFH').trim().slice(0, 500),
  });

  invalidate('wfh');
  return { success: true };
}

/**
 * Clear WFH rules by scope.
 * @param {object} opts
 * @param {'email'|'team'|'all'} opts.scope
 * @param {string} [opts.email]
 * @param {string} [opts.team]
 */
async function clearWFHRules({ scope, email, team, confirmAll }) {
  let query;
  if (scope === 'email' && email) {
    query = db().collection(COL_WFH).where('email', '==', String(email).toLowerCase());
  } else if (scope === 'team' && team) {
    query = db().collection(COL_WFH).where('team', '==', String(team).toUpperCase());
  } else if (scope === 'all') {
    if (confirmAll !== true) {
      throw new Error('clearWFHRules scope:all requires confirmAll:true to prevent accidental deletion');
    }
    query = db().collection(COL_WFH);
  } else {
    throw new Error('Invalid clearWFHRules scope');
  }

  const snap = await query.get();
  let removed = 0;
  const BATCH_SIZE = 450;
  const docs = snap.docs;

  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = db().batch();
    const chunk = docs.slice(i, i + BATCH_SIZE);
    for (const doc of chunk) {
      batch.delete(doc.ref);
      removed++;
    }
    await batch.commit();
  }

  invalidate('wfh');
  return { removed };
}

module.exports = {
  readWFH,
  wfhNoteFor,
  wfhSerializeRules,
  parseWFHDays,
  setWFHRule,
  clearWFHRules,
};
