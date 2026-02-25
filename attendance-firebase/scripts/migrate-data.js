#!/usr/bin/env node
'use strict';

/**
 * migrate-data.js
 *
 * One-time migration script: reads data from Google Sheets and writes to Firestore.
 *
 * Prerequisites:
 *   1. Create a Firebase service account key and save as ./service-account.json
 *   2. Enable the Google Sheets API in your GCP project
 *   3. Share your Google Sheet with the service account email (read-only)
 *   4. Set environment variables:
 *        SPREADSHEET_ID=<your google sheet id>
 *
 * Usage:
 *   node scripts/migrate-data.js
 */

const admin = require('firebase-admin');
const { google } = require('googleapis');
const path = require('path');

// ── Config ──
const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
if (!SPREADSHEET_ID) {
  console.error('ERROR: Set SPREADSHEET_ID environment variable');
  process.exit(1);
}

const SERVICE_ACCOUNT_PATH = process.env.SERVICE_ACCOUNT_PATH
  || path.join(__dirname, 'service-account.json');

// ── Initialize Firebase ──
const serviceAccount = require(SERVICE_ACCOUNT_PATH);
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});
const db = admin.firestore();

// ── Initialize Google Sheets ──
const auth = new google.auth.GoogleAuth({
  keyFile: SERVICE_ACCOUNT_PATH,
  scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
});
const sheets = google.sheets({ version: 'v4', auth });

// ── Constants (matching main.js) ──
const TEAMS_ALLOWED = ['Sales', 'HVO', 'CA'];
const TEAMS_UP_SET = new Set(TEAMS_ALLOWED.map(t => t.toUpperCase()));
const TEAM_CANON = new Map(TEAMS_ALLOWED.map(t => [t.toUpperCase(), t]));
const GRACE_MINUTES = 1;

// ── Helpers ──

function normalizeTeam(t) {
  if (!t) return '';
  const raw = String(t).trim();
  const upper = raw.toUpperCase();
  return TEAM_CANON.get(upper) || raw;
}

function personKey(name, email) {
  const e = String(email || '').trim().toLowerCase();
  if (e) return 'e:' + e;
  const n = String(name || '').trim().toLowerCase();
  return 'n:' + n;
}

function parseCellDate(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (!s) return null;
  // yyyy-mm-dd
  let m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (m) {
    const dt = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(dt.getTime()) ? null : dt;
  }
  // mm/dd/yyyy
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const dt = new Date(+m[3], +m[1] - 1, +m[2]);
    return isNaN(dt.getTime()) ? null : dt;
  }
  // Excel serial date
  if (/^\d+(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (Number.isFinite(num) && num > 1) {
      const base = new Date(Date.UTC(1899, 11, 30));
      const d = new Date(base.getTime() + Math.round(num) * 86400000);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function timeToMinutes(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v).trim())) {
    const num = Number(v);
    if (num >= 0 && num <= 1) return Math.round(num * 1440); // Excel fraction
    return num; // already minutes
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let hh = +m[1], mm = +m[2], ss = +(m[3] || 0);
  const ap = m[4] ? m[4].toUpperCase() : '';
  if (ap === 'PM' && hh < 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return hh * 60 + mm + (ss > 0 ? ss / 60 : 0);
}

function iso(d) {
  if (!d) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function canonStr(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// ── Read sheet helper ──

async function readSheet(sheetName) {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${sheetName}'`,
    });
    return res.data.values || [];
  } catch (err) {
    if (err.code === 400 || (err.message && err.message.includes('Unable to parse range'))) {
      console.log(`  Sheet "${sheetName}" not found, skipping.`);
      return [];
    }
    throw err;
  }
}

function findColIndex(header, name) {
  return header.findIndex(h => String(h || '').trim().toLowerCase() === name.toLowerCase());
}

// ── Batch write to Firestore ──

async function batchWrite(collection, docs) {
  const BATCH_SIZE = 450; // Firestore limit is 500
  let written = 0;
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = db.batch();
    const chunk = docs.slice(i, i + BATCH_SIZE);
    for (const { id, data } of chunk) {
      const ref = id ? db.collection(collection).doc(id) : db.collection(collection).doc();
      batch.set(ref, data);
    }
    await batch.commit();
    written += chunk.length;
    process.stdout.write(`  ${collection}: ${written}/${docs.length}\r`);
  }
  console.log(`  ${collection}: ${written} documents written.`);
}

// ── Migrate Entries ──

async function migrateEntries() {
  console.log('\n── Migrating Entries ──');
  const rows = await readSheet('Entries');
  if (rows.length < 2) { console.log('  No data.'); return; }

  const header = rows[0];
  const iName = findColIndex(header, 'Name');
  const iTeam = findColIndex(header, 'Team');
  const iDate = findColIndex(header, 'Date');
  const iTime = findColIndex(header, 'Earliest Swipe Time');
  const iEmail = findColIndex(header, 'Email');
  const iStart = findColIndex(header, 'Start Date');
  const iDayS = findColIndex(header, 'Day Status');
  const iIMER = findColIndex(header, 'IMER');

  // First pass: build team inference maps
  const teamByEmail = new Map();
  const teamByName = new Map();
  const rawRows = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const name = String(iName >= 0 && r[iName] != null ? r[iName] : '').trim();
    const date = iDate >= 0 ? parseCellDate(r[iDate]) : null;
    if (!name || !date) continue;

    const minutes = iTime >= 0 ? timeToMinutes(r[iTime]) : null;
    const emailRaw = iEmail >= 0 ? String(r[iEmail] || '').trim() : '';
    const imerRaw = iIMER >= 0 ? String(r[iIMER] || '').trim() : '';
    const email = (emailRaw || imerRaw || '').toLowerCase();
    const startDate = iStart >= 0 ? parseCellDate(r[iStart]) : null;
    const dayStatus = iDayS >= 0 ? String(r[iDayS] || '').trim() : '';

    const teamRaw = iTeam >= 0 ? r[iTeam] : null;
    let team = normalizeTeam(teamRaw);
    const teamUp = team ? team.toUpperCase() : '';
    if (teamUp && !TEAMS_UP_SET.has(teamUp)) team = '';

    rawRows.push({ name, team, date, minutes, email, startDate, dayStatus });

    if (team) {
      const ts = date.getTime();
      if (email) {
        const cur = teamByEmail.get(email);
        if (!cur || ts > cur.ts) teamByEmail.set(email, { team, ts });
      }
      const nk = canonStr(name);
      if (nk) {
        const cur = teamByName.get(nk);
        if (!cur || ts > cur.ts) teamByName.set(nk, { team, ts });
      }
    }
  }

  // Second pass: infer missing teams and build docs
  const docs = [];
  for (const p of rawRows) {
    let team = p.team;
    if (!team) {
      if (p.email && teamByEmail.has(p.email)) {
        team = teamByEmail.get(p.email).team;
      } else {
        const nk = canonStr(p.name);
        if (nk && teamByName.has(nk)) team = teamByName.get(nk).team;
      }
    }
    if (!team) continue;

    const teamUp = team.toUpperCase();
    const pKey = personKey(p.name, p.email);
    const dateISO = iso(p.date);
    const docId = `${teamUp}||${pKey}||${dateISO}`;

    docs.push({
      id: docId,
      data: {
        name: p.name,
        email: p.email,
        team: team,
        dateISO: dateISO,
        minutes: p.minutes,
        startDate: p.startDate ? iso(p.startDate) : null,
        dayStatus: p.dayStatus || '',
      },
    });
  }

  await batchWrite('entries', docs);
}

// ── Migrate Overrides ──

async function migrateOverrides() {
  console.log('\n── Migrating Overrides ──');
  const rows = await readSheet('Overrides');
  if (rows.length < 2) { console.log('  No data.'); return; }

  const header = rows[0];
  const iDate = findColIndex(header, 'Date');
  const iStat = findColIndex(header, 'Status');
  const iTeam = findColIndex(header, 'Team');
  const iEmail = findColIndex(header, 'Email');

  const docs = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const d = iDate >= 0 ? parseCellDate(r[iDate]) : null;
    const s = iStat >= 0 ? String(r[iStat] || '').trim() : '';
    if (!d || !s) continue;

    const team = iTeam >= 0 && r[iTeam] ? normalizeTeam(r[iTeam]) : null;
    const email = iEmail >= 0 && r[iEmail] ? String(r[iEmail]).trim().toLowerCase() : null;

    let scope = 'global';
    if (email) scope = 'person';
    else if (team) scope = 'team';

    docs.push({
      id: null,
      data: {
        dateISO: iso(d),
        status: s,
        scope,
        team: team ? team.toUpperCase() : null,
        email: email || null,
      },
    });
  }

  await batchWrite('overrides', docs);
}

// ── Migrate Justifications ──

async function migrateJustifications() {
  console.log('\n── Migrating Justifications ──');
  const rows = await readSheet('Justifications');
  if (rows.length < 2) { console.log('  No data.'); return; }

  const header = rows[0].map(canonStr);
  function idxOf(aliases) {
    for (let i = 0; i < header.length; i++) {
      if (aliases.includes(header[i])) return i;
    }
    return -1;
  }

  const iDate = idxOf(['date', 'fecha']);
  const iTeam = idxOf(['team', 'equipo']);
  const iEmail = idxOf(['email', 'correo', 'mail']);
  const iName = idxOf(['name', 'nombre']);
  const iJust = idxOf(['justified', 'justificado', 'mark']);
  const iFlag = idxOf(['flag', 'marcador', 'tag']);
  const iNote = idxOf(['note', 'justification', 'detalle', 'nota']);
  const iActor = idxOf(['actor email', 'actor', 'handled by', 'reviewed by', 'autorizo']);
  const iUpdated = idxOf(['updated at', 'timestamp', 'updated', 'ultima actualizacion']);

  const docs = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const d = iDate >= 0 ? parseCellDate(r[iDate]) : null;
    if (!d) continue;

    const tUp = iTeam >= 0 ? String(r[iTeam] || '').toUpperCase() : '';
    const email = iEmail >= 0 ? String(r[iEmail] || '').toLowerCase() : '';
    const name = iName >= 0 ? String(r[iName] || '') : '';
    const boolLegacy = iJust >= 0 ? !!r[iJust] : false;
    const flagCell = iFlag >= 0 ? canonStr(r[iFlag]) : '';

    let flag = 'none';
    if (flagCell === 'justified' || flagCell === 'justificado') flag = 'justified';
    else if (['bad', 'mala data', 'mala', 'bad data'].includes(flagCell)) flag = 'bad';
    else if (boolLegacy) flag = 'justified';

    if (flag === 'none') continue; // skip non-flagged records

    const pKey = personKey(name, email);
    const dateISO = iso(d);
    const docId = `${tUp}||${pKey}||${dateISO}`;
    const note = iNote >= 0 && r[iNote] != null ? String(r[iNote]).trim() : '';
    const actorEmail = iActor >= 0 && r[iActor] != null ? String(r[iActor]).trim() : '';
    const updatedAt = iUpdated >= 0 && r[iUpdated] ? String(r[iUpdated]).trim() : '';

    docs.push({
      id: docId,
      data: {
        dateISO,
        team: tUp,
        email,
        name,
        flag,
        note,
        actorEmail,
        updatedAt: updatedAt || new Date().toISOString(),
      },
    });
  }

  await batchWrite('justifications', docs);
}

// ── Migrate JustLog ──

async function migrateJustLog() {
  console.log('\n── Migrating JustLog ──');
  const rows = await readSheet('JustLog');
  if (rows.length < 2) { console.log('  No data.'); return; }

  const header = rows[0];
  const docs = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    docs.push({
      id: null,
      data: {
        timestamp: r[0] || '',
        actorEmail: r[1] || '',
        team: r[2] || '',
        email: r[3] || '',
        name: r[4] || '',
        dateISO: r[5] || '',
        oldFlag: r[6] || 'none',
        newFlag: r[7] || 'none',
        clientTime: r[8] || '',
        context: r[9] || '',
        note: r[10] || '',
        updatedAtISO: r[11] || '',
      },
    });
  }

  await batchWrite('justLog', docs);
}

// ── Migrate Schedules ──

async function migrateSchedules() {
  console.log('\n── Migrating Schedules ──');
  const rows = await readSheet('Schedules');
  if (rows.length < 2) { console.log('  No data.'); return; }

  const header = rows[0];
  const iFrom = findColIndex(header, 'Effective From');
  const iStart = findColIndex(header, 'Start Time');
  const iGrace = findColIndex(header, 'Grace Minutes');
  const iTeam = findColIndex(header, 'Team');
  const iEmail = findColIndex(header, 'Email');

  const docs = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const d = iFrom >= 0 ? parseCellDate(r[iFrom]) : null;
    if (!d) continue;

    const sMin = iStart >= 0 ? timeToMinutes(r[iStart]) : null;
    if (sMin == null) continue;

    const grace = iGrace >= 0 && r[iGrace] !== '' && r[iGrace] != null
      ? Number(r[iGrace]) : GRACE_MINUTES;

    const team = iTeam >= 0 && r[iTeam] ? normalizeTeam(r[iTeam]) : '';
    const email = iEmail >= 0 && r[iEmail] ? String(r[iEmail]).trim().toLowerCase() : '';

    let scope = 'global';
    if (email) scope = 'person';
    else if (team) scope = 'team';

    docs.push({
      id: null,
      data: {
        effectiveFromISO: iso(d),
        startTimeMinutes: sMin,
        graceMinutes: grace,
        threshold: sMin + grace,
        scope,
        team: team ? team.toUpperCase() : null,
        email: email || null,
      },
    });
  }

  await batchWrite('schedules', docs);
}

// ── Migrate WFH ──

async function migrateWFH() {
  console.log('\n── Migrating WFH ──');
  const rows = await readSheet('WFH');
  if (rows.length < 2) { console.log('  No data.'); return; }

  const header = rows[0].map(canonStr);
  function idxOf(list) {
    for (let i = 0; i < header.length; i++) {
      if (list.includes(header[i])) return i;
    }
    return -1;
  }

  const iFrom = idxOf(['effective from', 'from', 'start', 'start date']);
  const iTo = idxOf(['effective to', 'to', 'end', 'end date']);
  const iTeam = idxOf(['team', 'equipo']);
  const iEmail = idxOf(['email', 'correo', 'mail']);
  const iDays = idxOf(['days', 'day', 'weekdays', 'dias', 'dias semana']);
  const iNote = idxOf(['note', 'notes', 'reason', 'motivo']);

  if (iDays < 0) { console.log('  No "Days" column found.'); return; }

  // Day-of-week parsing (matching _parseWFHDays_ from main.js)
  function dowFromToken(token) {
    const t = canonStr(token);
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

  function parseWFHDays(value) {
    const out = new Set();
    const raw = String(value || '').trim();
    if (!raw) return Array.from(out);
    const normalized = raw.replace(/[–—]/g, '-');
    const parts = normalized.split(/[,;|]+/).map(s => s.trim()).filter(Boolean);
    const tokens = [];
    parts.forEach(p => tokens.push(...p.split(/\s+/).filter(Boolean)));
    tokens.forEach(tok => {
      const t = String(tok).trim().replace(/[–—]/g, '-');
      if (t.includes('-')) {
        const seg = t.split('-').map(x => x.trim()).filter(Boolean);
        if (seg.length === 2) {
          const a = dowFromToken(seg[0]);
          const b = dowFromToken(seg[1]);
          if (a != null && b != null) {
            if (a <= b) { for (let d = a; d <= b; d++) out.add(d); }
            else { for (let d = a; d <= 7; d++) out.add(d); for (let d = 1; d <= b; d++) out.add(d); }
            return;
          }
        }
      }
      const n = dowFromToken(t);
      if (n != null) out.add(n);
    });
    return Array.from(out).sort((a, b) => a - b);
  }

  const docs = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = iEmail >= 0 && r[iEmail] ? String(r[iEmail]).trim().toLowerCase() : '';
    const teamRaw = iTeam >= 0 && r[iTeam] ? normalizeTeam(r[iTeam]) : '';
    const teamUp = teamRaw ? teamRaw.toUpperCase() : '';
    if (!email && !teamUp) continue;

    const days = parseWFHDays(iDays >= 0 ? r[iDays] : '');
    if (!days.length) continue;

    const from = iFrom >= 0 ? parseCellDate(r[iFrom]) : null;
    const to = iTo >= 0 ? parseCellDate(r[iTo]) : null;
    const note = iNote >= 0 && r[iNote] != null ? String(r[iNote]).trim() : 'WFH';

    docs.push({
      id: null,
      data: {
        effectiveFrom: from ? iso(from) : null,
        effectiveTo: to ? iso(to) : null,
        team: teamUp || null,
        email: email || null,
        days,
        note,
      },
    });
  }

  await batchWrite('wfh', docs);
}

// ── Seed config document ──

async function seedConfig() {
  console.log('\n── Seeding config/system ──');
  await db.collection('config').doc('system').set({
    teamsAllowed: TEAMS_ALLOWED,
    anchorStartISO: '2025-02-01',
    scheduleHHMM: '08:00',
    defaultGraceMinutes: 1,
    defaultThresholdMinutes: 481,
    quarterAnchorISO: '2025-02-01',
    quarterCycle: [
      { name: 'Q1', months: [2, 3, 4], span: 'Feb\u2013Abr' },
      { name: 'Q2', months: [5, 6, 7], span: 'May\u2013Jul' },
      { name: 'Q3', months: [8, 9, 10], span: 'Ago\u2013Oct' },
      { name: 'Q4', months: [11, 12, 1], span: 'Nov\u2013Ene' },
    ],
    flagJustifiers: Array.from(new Set([
      'manager.one@yourcompany.com',
      'manager.two@yourcompany.com',
      'manager.three@yourcompany.com',
      'manager.four@yourcompany.com',
      'manager.five@yourcompany.com',
      'manager.six@yourcompany.com',
      'manager.seven@yourcompany.com',
      'admin@yourcompany.com',
      'manager.eight@yourcompany.com',
    ])),
    attendanceGoalPct: 95,
    timezone: 'America/Mexico_City',
  });
  console.log('  config/system written.');
}

// ── Main ──

async function main() {
  console.log('=== Office Attendance: Google Sheets → Firestore Migration ===');
  console.log(`Spreadsheet: ${SPREADSHEET_ID}\n`);

  await migrateEntries();
  await migrateOverrides();
  await migrateJustifications();
  await migrateJustLog();
  await migrateSchedules();
  await migrateWFH();
  await seedConfig();

  console.log('\n=== Migration complete! ===');
  process.exit(0);
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
