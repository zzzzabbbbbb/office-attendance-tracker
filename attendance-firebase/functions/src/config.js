'use strict';

const admin = require('firebase-admin');

// ── Timezone ──
const TZ = 'America/Mexico_City';

// ── Teams ──
const TEAMS_ALLOWED = ['Sales', 'HVO', 'CA', 'Support'];
const TEAMS_UP_SET = new Set(TEAMS_ALLOWED.map(t => t.toUpperCase()));
const TEAM_CANON = new Map(TEAMS_ALLOWED.map(t => [t.toUpperCase(), t]));

// ── Scheduling defaults ──
const SCHEDULE_HHMM = '08:00';
const GRACE_MINUTES = 1;
const DEFAULT_THRESHOLD_MIN = (() => {
  const [h, m] = SCHEDULE_HHMM.split(':').map(Number);
  return h * 60 + m + GRACE_MINUTES;
})();

// ── Date anchors ──
const ANCHOR_START_ISO = '2025-02-01';

// ── Quarters ──
const Q_ANCHOR_ISO = '2025-02-01';
const QUARTER_CYCLE = [
  { name: 'Q1', months: [2, 3, 4],   span: 'Feb\u2013Abr' },
  { name: 'Q2', months: [5, 6, 7],   span: 'May\u2013Jul' },
  { name: 'Q3', months: [8, 9, 10],  span: 'Ago\u2013Oct' },
  { name: 'Q4', months: [11, 12, 1], span: 'Nov\u2013Ene' },
];
const QUARTER_EXPECT_FROM_START = true;
const MIN_DAYS_Q = 10;

// ── Goals ──
const ATTENDANCE_GOAL_PCT = 95;

// ── Authorization ──
const _FALLBACK_JUSTIFIERS = new Set([
  'manager.one@yourcompany.com',
  'manager.two@yourcompany.com',
  'manager.three@yourcompany.com',
  'manager.four@yourcompany.com',
  'manager.five@yourcompany.com',
  'manager.six@yourcompany.com',
  'manager.seven@yourcompany.com',
  'admin@yourcompany.com',
  'manager.eight@yourcompany.com',
  'manager.nine@yourcompany.com',
  'manager.ten@yourcompany.com',
  'manager.eleven@yourcompany.com',
  'manager.twelve@yourcompany.com',
  'manager.thirteen@yourcompany.com',
  'manager.fourteen@yourcompany.com',
  'manager.fifteen@yourcompany.com',
  'manager.sixteen@yourcompany.com',
  'manager.seventeen@yourcompany.com',
  'manager.eighteen@yourcompany.com',
  'manager.nineteen@yourcompany.com',
]);

let _justifiersCache = null;
let _justifiersCacheTs = 0;
const _JUSTIFIERS_TTL_MS = 5 * 60 * 1000;

async function _loadJustifiers() {
  const now = Date.now();
  if (_justifiersCache && (now - _justifiersCacheTs) < _JUSTIFIERS_TTL_MS) return _justifiersCache;
  try {
    const doc = await admin.firestore().collection(COL_CONFIG).doc('justifiers').get();
    if (doc.exists && Array.isArray(doc.data().emails)) {
      _justifiersCache = new Set(doc.data().emails.map(e => String(e).trim().toLowerCase()));
      _justifiersCacheTs = now;
      return _justifiersCache;
    }
  } catch (err) {
    console.warn('Failed to load justifiers from Firestore, using fallback:', err.message);
  }
  return _FALLBACK_JUSTIFIERS;
}

// Synchronous check against fallback (kept for backward compatibility)
const FLAG_JUSTIFIERS = _FALLBACK_JUSTIFIERS;

async function isAllowedJustifier(email) {
  if (!email) return false;
  const justifiers = await _loadJustifiers();
  return justifiers.has(String(email).trim().toLowerCase());
}

// ── Month names ──
const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ── Firestore collection names ──
const COL_ENTRIES        = 'entries';
const COL_OVERRIDES      = 'overrides';
const COL_JUSTIFICATIONS = 'justifications';
const COL_JUST_LOG       = 'justLog';
const COL_SCHEDULES      = 'schedules';
const COL_WFH            = 'wfh';
const COL_CONFIG         = 'config';

module.exports = {
  TZ,
  TEAMS_ALLOWED,
  TEAMS_UP_SET,
  TEAM_CANON,
  SCHEDULE_HHMM,
  GRACE_MINUTES,
  DEFAULT_THRESHOLD_MIN,
  ANCHOR_START_ISO,
  Q_ANCHOR_ISO,
  QUARTER_CYCLE,
  QUARTER_EXPECT_FROM_START,
  MIN_DAYS_Q,
  ATTENDANCE_GOAL_PCT,
  FLAG_JUSTIFIERS,
  isAllowedJustifier,
  MONTH_NAMES_ES,
  MONTH_NAMES_EN,
  COL_ENTRIES,
  COL_OVERRIDES,
  COL_JUSTIFICATIONS,
  COL_JUST_LOG,
  COL_SCHEDULES,
  COL_WFH,
  COL_CONFIG,
};
