'use strict';

const { DateTime } = require('luxon');
const { TZ, TEAMS_ALLOWED, TEAM_CANON, TEAMS_UP_SET, GRACE_MINUTES, SCHEDULE_HHMM, MONTH_NAMES_ES, MONTH_NAMES_EN } = require('../config');

// ── Date helpers ──

/** Format Date → 'yyyy-MM-dd' in Mexico City timezone */
function iso_(d) {
  return DateTime.fromJSDate(d, { zone: TZ }).toFormat('yyyy-MM-dd');
}

/** Format Date → 'yyyy-MM-dd\'T\'HH:mm:ss' */
function isoDateTime_(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  return DateTime.fromJSDate(d, { zone: TZ }).toFormat("yyyy-MM-dd'T'HH:mm:ss");
}

/** Format Date → 'yyyy-MM' */
function ym_(d) {
  return DateTime.fromJSDate(d, { zone: TZ }).toFormat('yyyy-MM');
}

/** Strip time component from a Date (noon UTC to avoid TZ day-shift) */
function dateOnly_(d) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0, 0));
}

/** Parse 'yyyy-MM-dd' string to Date at noon UTC (or null) */
function safeFromISO_(s) {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12, 0, 0, 0));
  return isNaN(dt.getTime()) ? null : dt;
}

/** Add n days to a Date */
function addDays_(d, n) {
  return new Date(d.getTime() + n * 86400000);
}

/** Is the date Monday–Friday? (timezone-aware) */
function isMonToFri_(d) {
  const dt = DateTime.fromJSDate(d, { zone: TZ });
  return dt.weekday >= 1 && dt.weekday <= 5;
}

/** Add n months to a Date (sets to 1st of resulting month, noon UTC) */
function addMonths_(dateObj, n) {
  const d = new Date(dateObj.getTime());
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCHours(12, 0, 0, 0);
  return d;
}

// ── Team/Person helpers ──

function normalizeTeam_(t) {
  if (!t) return '';
  const raw = String(t).trim();
  const upper = raw.toUpperCase();
  return TEAM_CANON.get(upper) || raw;
}

function personKey_(name, email) {
  const e = String(email || '').trim().toLowerCase();
  if (e) return 'e:' + e;
  const n = String(name || '').trim().toLowerCase();
  return 'n:' + n;
}

// ── Time helpers ──

function minutesToHHMMSS_(min) {
  if (min == null || isNaN(min)) return '\u2014';
  let total = Math.round(min * 60);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = n => (n < 10 ? '0' + n : n);
  return `${p(h)}:${p(m)}:${p(s)}`;
}

function minutesToHHMM_(min) {
  if (min == null || isNaN(min)) return '\u2014';
  const h = Math.floor(min / 60);
  const m = min % 60;
  const p = n => (n < 10 ? '0' + n : n);
  return `${p(h)}:${p(m)}`;
}

const _RE_HHMMSS_AP = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i;

function timeToMinutes_(v) {
  if (v == null || v === '') return null;
  // Date object — extract hours/min/sec in TZ
  if (Object.prototype.toString.call(v) === '[object Date]') {
    const dt = DateTime.fromJSDate(v, { zone: TZ });
    return dt.hour * 60 + dt.minute + (dt.second > 0 ? dt.second / 60 : 0);
  }
  // Number (Excel fraction-of-day)
  if (typeof v === 'number') return Math.round(v * 1440);
  // String "HH:MM:SS AM/PM"
  const s = String(v).trim();
  const m = s.match(_RE_HHMMSS_AP);
  if (!m) return null;
  let hh = +m[1], mm = +m[2], ss = +(m[3] || 0);
  const ap = m[4] ? m[4].toUpperCase() : '';
  if (ap === 'PM' && hh < 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return hh * 60 + mm + (ss > 0 ? ss / 60 : 0);
}

// ── Label helpers ──

function monthNameSpanish_(ym) {
  if (!ym || typeof ym !== 'string') return ym || '';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const monthNum = Number(parts[1]);
  if (!monthNum || monthNum < 1 || monthNum > 12) return ym;
  return MONTH_NAMES_ES[monthNum - 1] + ' ' + year;
}

function monthNameEnglish_(ym) {
  if (!ym || typeof ym !== 'string') return ym || '';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const monthNum = Number(parts[1]);
  if (!monthNum || monthNum < 1 || monthNum > 12) return ym;
  return MONTH_NAMES_EN[monthNum - 1] + ' ' + year;
}

function formatPercentLabel_(val) {
  if (val == null || val === '') return '\u2014';
  const num = typeof val === 'number' ? val : Number(val);
  if (isNaN(num)) return '\u2014';
  return num.toFixed(1) + '%';
}

function formatIntegerLabel_(val) {
  const num = Number(val);
  return Number.isFinite(num) ? String(Math.round(num)) : '0';
}

/** Parse flexible date cell (supports ISO, mm/dd/yyyy, Excel serial) */
function parseCellDate_(v) {
  if (v == null || v === '') return null;
  if (Object.prototype.toString.call(v) === '[object Date]') return dateOnly_(v);

  // Firestore Timestamp
  if (v && typeof v.toDate === 'function') return dateOnly_(v.toDate());

  // Excel serial date
  if (typeof v === 'number' && Number.isFinite(v)) {
    const base = new Date(Date.UTC(1899, 11, 30));
    const d = new Date(base.getTime() + Math.round(v) * 86400000);
    return isNaN(d.getTime()) ? null : dateOnly_(d);
  }

  const s = String(v || '').trim();
  if (!s) return null;
  const token = String(s.split(/[\sT]/)[0] || '').replace(/,+$/, '').trim();
  const str = token || s;
  const norm = String(str).replace(/[.\u2013\u2014\u2212]/g, '-');

  // yyyy-mm-dd
  let m = norm.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (m) {
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0, 0));
    if (!isNaN(dt.getTime()) && dt.getUTCFullYear() === y && dt.getUTCMonth() === (mo - 1) && dt.getUTCDate() === d) {
      return dt;
    }
    return null;
  }

  // mm/dd/yyyy or dd/mm/yyyy — prefer MDY
  m = norm.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3];
    function build(mo, d) {
      const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0, 0));
      if (isNaN(dt.getTime())) return null;
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== (mo - 1) || dt.getUTCDate() !== d) return null;
      return dt;
    }
    const asMDY = build(a, b);
    const asDMY = build(b, a);
    if (asMDY && !asDMY) return asMDY;
    if (!asMDY && asDMY) return asDMY;
    if (!asMDY && !asDMY) return null;
    return asMDY;
  }

  const d = new Date(v);
  return isNaN(d.getTime()) ? null : dateOnly_(d);
}

/** Empty metrics object (used as fallback) */
function emptyMetrics_() {
  return {
    expected: 0, present: 0, ontime: 0, late: 0, absent: 0, justifiedLate: 0,
    attendance_pct: null, compliance_pct: null, total_pct: null,
    sinceISO: '', toISO: '',
  };
}

module.exports = {
  iso_,
  isoDateTime_,
  ym_,
  dateOnly_,
  safeFromISO_,
  addDays_,
  isMonToFri_,
  addMonths_,
  normalizeTeam_,
  personKey_,
  minutesToHHMMSS_,
  minutesToHHMM_,
  timeToMinutes_,
  monthNameSpanish_,
  monthNameEnglish_,
  formatPercentLabel_,
  formatIntegerLabel_,
  parseCellDate_,
  emptyMetrics_,
};
