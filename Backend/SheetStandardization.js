const STD = {
  SHEETS: {
    ENTRIES: 'Entries',
    EMAIL_ALIASES: 'EmailAliases',
    ROSTER: 'Roster',
    OPS_LOG: 'OpsLog',
    DATA_QA: 'DataQA',
    INGEST_QA: 'IngestQA', // opcional (si existe)
  },
  TEAMS: ['Sales', 'HVO', 'CA'],
  ROSTER_HEADERS: [
    'Canonical Email',
    'Team',
    'Name',
    'Start Date',
    'Active',
    'First Seen',
    'Last Seen',
    'Swipes',
    'Notes'
  ],
};

// ---------------------------
// Menú
// ---------------------------
function onOpen(e){
  _std_tryAddMenu_();
}

function onInstall(e){
  _std_tryAddMenu_();
}

function _std_tryAddMenu_(){
  // Si corres onOpen desde el editor de Apps Script, NO hay UI y esto truena.
  // En cambio, cuando abres la Sheet normalmente, sí hay UI y el menú se crea.
  try {
    SpreadsheetApp.getUi()
      .createMenu('Attendance Ops')
      .addItem('Setup (create sheets + validations)', 'std_setup')
      .addSeparator()
      .addItem('Sync Roster from Entries', 'std_syncRosterFromEntries')
      .addItem('Backfill Entries.Team from Roster (dry run)', 'std_backfillEntriesTeamFromRoster_dryRun')
      .addItem('Backfill Entries.Team from Roster (write)', 'std_backfillEntriesTeamFromRoster')
      .addSeparator()
      .addItem('Generate DataQA', 'std_generateDataQA')
      .addSeparator()
      .addItem('Install daily trigger', 'std_installTriggers')
      .addItem('Remove triggers', 'std_removeTriggers')
      .addToUi();
  } catch(err){
    Logger.log('No UI context for menu (OK if running from editor/trigger): ' + err);
  }
}

// ---------------------------
// Setup
// ---------------------------
function std_setup(){
  const lock = LockService.getDocumentLock();
  lock.waitLock(30 * 1000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const entries = _std_getOrCreateSheet_(ss, STD.SHEETS.ENTRIES, false);
    if (!entries) throw new Error('No existe la hoja "Entries"');

    // Crear hojas auxiliares
    _std_getOrCreateSheet_(ss, STD.SHEETS.ROSTER, true, STD.ROSTER_HEADERS);
    _std_getOrCreateSheet_(ss, STD.SHEETS.OPS_LOG, true, ['Timestamp','Action','Details']);
    _std_getOrCreateSheet_(ss, STD.SHEETS.DATA_QA, true, ['Generated At','Metric','Value']);

    // Validación y formatos en Entries
    const schema = _std_getEntriesSchema_(entries);
    if (schema.teamCol){
      _std_applyTeamValidation_(entries, schema.teamCol);
      _std_applyTeamBlankHighlight_(entries, schema.teamCol);
    }
    if (schema.dateCol) entries.getRange(2, schema.dateCol, Math.max(entries.getLastRow()-1,1), 1).setNumberFormat('yyyy-MM-dd');
    if (schema.startDateCol) entries.getRange(2, schema.startDateCol, Math.max(entries.getLastRow()-1,1), 1).setNumberFormat('yyyy-MM-dd');
    if (schema.timeCol) entries.getRange(2, schema.timeCol, Math.max(entries.getLastRow()-1,1), 1).setNumberFormat('h:mm:ss AM/PM');

    _std_log_('setup', 'Sheets ensured + validations applied');
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------
// Roster
// ---------------------------
function std_syncRosterFromEntries(){
  const lock = LockService.getDocumentLock();
  lock.waitLock(30 * 1000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const entries = ss.getSheetByName(STD.SHEETS.ENTRIES);
    const rosterSh = _std_getOrCreateSheet_(ss, STD.SHEETS.ROSTER, true, STD.ROSTER_HEADERS);
    if (!entries) throw new Error('No existe la hoja "Entries"');

    const aliasMap = _std_readEmailAliases_(ss);
    const schema = _std_getEntriesSchema_(entries);
    if (!schema.emailCol && !schema.imerCol) throw new Error('Entries: falta Email/IMER');
    if (!schema.nameCol) throw new Error('Entries: falta Name');
    if (!schema.dateCol) throw new Error('Entries: falta Date');

    const lastRow = entries.getLastRow();
    if (lastRow < 2){
      _std_log_('syncRoster', 'Entries vacío');
      return;
    }

    const n = lastRow - 1;
    const range = entries.getRange(2, 1, n, entries.getLastColumn());
    const vals = range.getValues();

    // Cargar roster actual (para NO perder entradas manuales)
    const currentRoster = _std_readRoster_(rosterSh);

    // Construir roster derivado desde Entries
    const derived = new Map(); // email -> info (desde Entries)
    vals.forEach(row => {
      const name = String(row[schema.nameCol-1] || '').trim();
      if (!name) return;
      const emailRaw = schema.emailCol ? String(row[schema.emailCol-1] || '').trim() : '';
      const imerRaw  = schema.imerCol ? String(row[schema.imerCol-1] || '').trim() : '';
      const email = _std_canonEmail_(emailRaw || imerRaw, aliasMap);
      if (!email) return;

      const teamCell = schema.teamCol ? String(row[schema.teamCol-1] || '').trim() : '';
      const team = _std_normTeam_(teamCell);

      const date = row[schema.dateCol-1];
      const d = _std_parseDate_(date);
      if (!d) return;
      const t = d.getTime();

      const startDate = schema.startDateCol ? _std_parseDate_(row[schema.startDateCol-1]) : null;

      if (!derived.has(email)){
        derived.set(email, {
          email,
          team: team || '',
          teamTs: team ? t : 0,
          name,
          startDate: startDate || null,
          firstSeen: d,
          lastSeen: d,
          swipes: 1,
        });
      } else {
        const cur = derived.get(email);
        cur.swipes += 1;
        if (t < cur.firstSeen.getTime()) cur.firstSeen = d;
        if (t > cur.lastSeen.getTime()) cur.lastSeen = d;
        // Preferir último team no vacío (por fecha)
        if (team && t > (cur.teamTs || 0)){
          cur.team = team;
          cur.teamTs = t;
        }
        if (startDate){
          if (!cur.startDate || startDate.getTime() < cur.startDate.getTime()) cur.startDate = startDate;
        }
        // Actualiza nombre si está vacío
        if (!cur.name && name) cur.name = name;
      }
    });

    // Merge: unión (preserva manuales) + no pisar Team/Active/Notes si ya existe
    const outMap = new Map();
    currentRoster.forEach((r, email)=>{
      outMap.set(email, {
        email,
        team: r.team || '',
        name: r.name || '',
        startDate: r.startDate || null,
        active: (r.active === false) ? false : true,
        firstSeen: r.firstSeen || null,
        lastSeen: r.lastSeen || null,
        swipes: Number(r.swipes || 0) || 0,
        notes: r.notes || ''
      });
    });

    derived.forEach((info, email)=>{
      const cur = outMap.get(email);
      if (!cur){
        outMap.set(email, {
          email,
          team: info.team || '',
          name: info.name || '',
          startDate: info.startDate || null,
          active: true,
          firstSeen: info.firstSeen || null,
          lastSeen: info.lastSeen || null,
          swipes: Number(info.swipes || 0) || 0,
          notes: ''
        });
        return;
      }
      // Team/Active/Notes se respetan si ya estaban (Team solo se llena si estaba vacío)
      if (!cur.team && info.team) cur.team = info.team;
      if (!cur.name && info.name) cur.name = info.name;
      if (info.startDate){
        if (!cur.startDate || info.startDate.getTime() < cur.startDate.getTime()) cur.startDate = info.startDate;
      }
      if (info.firstSeen){
        if (!cur.firstSeen || info.firstSeen.getTime() < cur.firstSeen.getTime()) cur.firstSeen = info.firstSeen;
      }
      if (info.lastSeen){
        if (!cur.lastSeen || info.lastSeen.getTime() > cur.lastSeen.getTime()) cur.lastSeen = info.lastSeen;
      }
      // Swipes desde Entries es “fuente de verdad” si existe
      cur.swipes = Number(info.swipes || cur.swipes || 0) || 0;
    });

    const out = Array.from(outMap.values())
      .sort((a,b)=>{
        const ta=(a.team||'').localeCompare(b.team||'');
        if (ta) return ta;
        const na=(a.name||'').localeCompare(b.name||'');
        if (na) return na;
        return (a.email||'').localeCompare(b.email||'');
      })
      .map(r=>[
        r.email,
        r.team,
        r.name,
        r.startDate ? _std_asDate_(r.startDate) : '',
        r.active ? 'TRUE' : 'FALSE',
        r.firstSeen ? _std_asDate_(r.firstSeen) : '',
        r.lastSeen ? _std_asDate_(r.lastSeen) : '',
        Number(r.swipes || 0),
        r.notes || ''
      ]);

    // Escribir roster (replace completo, simple y determinista)
    rosterSh.clearContents();
    rosterSh.getRange(1,1,1,STD.ROSTER_HEADERS.length).setValues([STD.ROSTER_HEADERS]);
    if (out.length){
      rosterSh.getRange(2,1,out.length,STD.ROSTER_HEADERS.length).setValues(out);
      // Formatos
      rosterSh.getRange('D:D').setNumberFormat('yyyy-MM-dd');
      rosterSh.getRange('F:G').setNumberFormat('yyyy-MM-dd');
      _std_applyTeamValidation_(rosterSh, 2);
    }

    _std_log_('syncRoster', `Roster rows=${out.length} (merged)`);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------
// Backfill Team
// ---------------------------
function std_backfillEntriesTeamFromRoster_dryRun(){ std_backfillEntriesTeamFromRoster({ dryRun:true }); }

function std_backfillEntriesTeamFromRoster(opts){
  opts = opts || {};
  const dryRun = !!opts.dryRun;

  const lock = LockService.getDocumentLock();
  lock.waitLock(30 * 1000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const entries = ss.getSheetByName(STD.SHEETS.ENTRIES);
    const rosterSh = ss.getSheetByName(STD.SHEETS.ROSTER);
    if (!entries) throw new Error('No existe la hoja "Entries"');
    if (!rosterSh) throw new Error('No existe la hoja "Roster" (corre std_setup)');

    const aliasMap = _std_readEmailAliases_(ss);
    const roster = _std_readRoster_(rosterSh); // email -> { team, active }

    const schema = _std_getEntriesSchema_(entries);
    if (!schema.teamCol) throw new Error('Entries: falta Team/TEAM');
    if (!schema.emailCol && !schema.imerCol) throw new Error('Entries: falta Email/IMER');

    const lastRow = entries.getLastRow();
    if (lastRow < 2) return;
    const n = lastRow - 1;

    const teamRange = entries.getRange(2, schema.teamCol, n, 1);
    const teamVals = teamRange.getValues();
    const emailVals = schema.emailCol ? entries.getRange(2, schema.emailCol, n, 1).getValues() : null;
    const imerVals  = schema.imerCol ? entries.getRange(2, schema.imerCol, n, 1).getValues() : null;

    let filled = 0;
    let unresolved = 0;
    let skippedInactive = 0;

    const out = teamVals.map(r => [String(r[0] || '').trim()]);
    const unknownEmails = new Set();

    for (let i=0;i<n;i++){
      const curTeam = _std_normTeam_(out[i][0]);
      if (curTeam){
        out[i][0] = curTeam;
        continue;
      }
      const emailRaw = emailVals ? String(emailVals[i][0] || '').trim() : '';
      const imerRaw  = imerVals ? String(imerVals[i][0] || '').trim() : '';
      const email = _std_canonEmail_(emailRaw || imerRaw, aliasMap);
      if (!email){
        unresolved++;
        continue;
      }
      const r = roster.get(email);
      if (!r || !r.team){
        unknownEmails.add(email);
        unresolved++;
        continue;
      }
      if (r.active === false){
        skippedInactive++;
        continue;
      }
      out[i][0] = r.team;
      filled++;
    }

    _std_log_(
      'backfillTeam',
      `dryRun=${dryRun} filled=${filled} unresolved=${unresolved} skippedInactive=${skippedInactive} unknownEmails=${unknownEmails.size}`
    );

    if (unknownEmails.size){
      _std_log_('backfillTeam_unknownEmails', Array.from(unknownEmails).slice(0, 200).join(', '));
    }

    if (!dryRun && filled){
      teamRange.setValues(out);
    }
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------
// QA
// ---------------------------
function std_generateDataQA(opts){
  opts = opts || {};
  const lock = LockService.getDocumentLock();
  lock.waitLock(30 * 1000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const entries = ss.getSheetByName(STD.SHEETS.ENTRIES);
    const rosterSh = ss.getSheetByName(STD.SHEETS.ROSTER);
    const qaSh = _std_getOrCreateSheet_(ss, STD.SHEETS.DATA_QA, true, ['Generated At','Metric','Value']);
    if (!entries) throw new Error('No existe la hoja "Entries"');
    if (!rosterSh) throw new Error('No existe la hoja "Roster"');

    const aliasMap = _std_readEmailAliases_(ss);
    const roster = _std_readRoster_(rosterSh);
    const schema = _std_getEntriesSchema_(entries);

    const lastRow = entries.getLastRow();
    const n = Math.max(0, lastRow - 1);
    const now = new Date();

    let missingTeam = 0;
    let missingEmail = 0;
    let unknownInRoster = 0;
    let lastDataDate = null;

    const unknownEmails = new Set();

    if (n && schema.dateCol){
      const dateVals = entries.getRange(2, schema.dateCol, n, 1).getValues();
      dateVals.forEach(v=>{
        const d = _std_parseDate_(v[0]);
        if (!d) return;
        if (!lastDataDate || d.getTime() > lastDataDate.getTime()) lastDataDate = d;
      });
    }

    if (n){
      const teamVals = schema.teamCol ? entries.getRange(2, schema.teamCol, n, 1).getValues() : null;
      const emailVals = schema.emailCol ? entries.getRange(2, schema.emailCol, n, 1).getValues() : null;
      const imerVals  = schema.imerCol ? entries.getRange(2, schema.imerCol, n, 1).getValues() : null;

      for (let i=0;i<n;i++){
        const team = teamVals ? _std_normTeam_(teamVals[i][0]) : '';
        if (!team) missingTeam++;
        const email = _std_canonEmail_(
          (emailVals ? emailVals[i][0] : '') || (imerVals ? imerVals[i][0] : ''),
          aliasMap
        );
        if (!email){
          missingEmail++;
          continue;
        }
        const r = roster.get(email);
        if (!r || !r.team){
          unknownInRoster++;
          unknownEmails.add(email);
        }
      }
    }

    // Personas activas sin actividad reciente (ej. 21 días)
    const inactiveDays = Number(opts.inactiveDays || 21);
    const cutoff = new Date(Date.now() - inactiveDays*86400000);
    const rosterNoRecent = [];
    roster.forEach((r, email)=>{
      if (r.active !== false && r.lastSeen && r.lastSeen.getTime && r.lastSeen.getTime() < cutoff.getTime()){
        rosterNoRecent.push(email);
      }
    });
    rosterNoRecent.sort();

    qaSh.clearContents();
    qaSh.getRange(1,1,1,3).setValues([['Generated At','Metric','Value']]);
    const rows = [
      [now, 'Entries rows', n],
      [now, 'Missing TEAM rows', missingTeam],
      [now, 'Missing Email/IMER rows', missingEmail],
      [now, 'Emails not in Roster / no Team in Roster', unknownInRoster],
      [now, 'Latest data date (Entries)', lastDataDate ? Utilities.formatDate(lastDataDate, Session.getScriptTimeZone(), 'yyyy-MM-dd') : '—'],
      [now, `Roster active w/o activity in ${inactiveDays}d`, rosterNoRecent.length],
    ];
    qaSh.getRange(2,1,rows.length,3).setValues(rows);

    // Sección de detalle
    let r0 = 2 + rows.length + 2;
    qaSh.getRange(r0,1,1,1).setValue('Unknown emails (sample)');
    r0++;
    const unknownList = Array.from(unknownEmails).sort();
    const sample = unknownList.slice(0, 200).map(e=>[e]);
    if (sample.length){
      qaSh.getRange(r0,1,sample.length,1).setValues(sample);
      r0 += sample.length + 2;
    } else {
      qaSh.getRange(r0,1,1,1).setValue('—');
      r0 += 3;
    }
    qaSh.getRange(r0,1,1,1).setValue(`Roster active with no activity in ${inactiveDays}d (sample)`);
    r0++;
    const sample2 = rosterNoRecent.slice(0,200).map(e=>[e]);
    if (sample2.length){
      qaSh.getRange(r0,1,sample2.length,1).setValues(sample2);
    } else {
      qaSh.getRange(r0,1,1,1).setValue('—');
    }

    qaSh.getRange('A:A').setNumberFormat('yyyy-MM-dd HH:mm:ss');
    _std_log_('dataQA', `rows=${n} missingTeam=${missingTeam} unknownEmails=${unknownEmails.size}`);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------
// Triggers
// ---------------------------
function std_daily(){
  // Job diario: mantener roster, rellenar team, QA
  std_syncRosterFromEntries();
  std_backfillEntriesTeamFromRoster({ dryRun:false });
  std_generateDataQA({ inactiveDays:21 });
}

function std_installTriggers(){
  std_removeTriggers();
  ScriptApp.newTrigger('std_daily')
    .timeBased()
    .everyDays(1)
    .atHour(2) // 02:00 local
    .create();
  _std_log_('triggers', 'Installed std_daily @ 02:00');
}

function std_removeTriggers(){
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(t=>{
    const fn = t.getHandlerFunction();
    if (fn === 'std_daily') ScriptApp.deleteTrigger(t);
  });
  _std_log_('triggers', 'Removed std_daily triggers');
}

// ---------------------------
// Helpers
// ---------------------------
function _std_getOrCreateSheet_(ss, name, createIfMissing, headers){
  let sh = ss.getSheetByName(name);
  if (!sh && createIfMissing){
    sh = ss.insertSheet(name);
  }
  if (sh && headers && headers.length){
    const has = sh.getLastRow() >= 1;
    if (!has){
      sh.getRange(1,1,1,headers.length).setValues([headers]);
    }
  }
  return sh;
}

function _std_applyTeamValidation_(sheet, col){
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(STD.TEAMS, true)
    .setAllowInvalid(true) // no bloquea
    .build();
  const lastRow = Math.max(sheet.getLastRow(), 2);
  sheet.getRange(2, col, lastRow-1, 1).setDataValidation(rule);
}

function _std_applyTeamBlankHighlight_(sheet, col){
  const rules = sheet.getConditionalFormatRules() || [];
  const range = sheet.getRange(2, col, Math.max(sheet.getLastRow()-1,1), 1);
  const newRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(`=LEN(TRIM(${_std_colA1_(col)}2))=0`)
    .setBackground('#fde68a') // amber-200
    .setRanges([range])
    .build();
  // Mantener reglas existentes
  rules.push(newRule);
  sheet.setConditionalFormatRules(rules);
}

function _std_colA1_(col){
  let n = col;
  let s = '';
  while (n > 0){
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function _std_getEntriesSchema_(sheet){
  const lastCol = sheet.getLastColumn();
  const header = sheet.getRange(1,1,1,lastCol).getValues()[0]
    .map(v=>String(v||'').trim());
  const headerLow = header.map(h=>h.toLowerCase());
  function idx(name){
    const i = headerLow.findIndex(h=>h===String(name).toLowerCase());
    return i>=0 ? i+1 : 0;
  }
  // acepta "team" o "team" en mayúsculas "TEAM"
  const teamCol = idx('team') || idx('TEAM');
  return {
    nameCol: idx('name'),
    imerCol: idx('imer'),
    teamCol,
    dateCol: idx('date'),
    timeCol: idx('earliest swipe time'),
    emailCol: idx('email'),
    startDateCol: idx('start date'),
    dayStatusCol: idx('day status'),
  };
}

function _std_normTeam_(t){
  const raw = String(t || '').trim();
  if (!raw) return '';
  const up = raw.toUpperCase();
  const found = STD.TEAMS.find(x => x.toUpperCase() === up);
  return found || '';
}

function _std_readEmailAliases_(ss){
  const sh = ss.getSheetByName(STD.SHEETS.EMAIL_ALIASES);
  const map = new Map();
  if (!sh || sh.getLastRow() < 2) return map;
  const vals = sh.getDataRange().getValues();
  const hdr = vals[0].map(x=>String(x||'').trim().toLowerCase());
  const iAlias = hdr.indexOf('alias email');
  const iCanon = hdr.indexOf('canonical email');
  if (iAlias < 0 || iCanon < 0){
    // soporta hoja de 2 columnas sin headers estándar
    for (let r=1;r<vals.length;r++){
      const a = String(vals[r][0]||'').trim().toLowerCase();
      const c = String(vals[r][1]||'').trim().toLowerCase();
      if (a && c) map.set(a, c);
    }
    return map;
  }
  for (let r=1;r<vals.length;r++){
    const a = String(vals[r][iAlias]||'').trim().toLowerCase();
    const c = String(vals[r][iCanon]||'').trim().toLowerCase();
    if (a && c) map.set(a, c);
  }
  return map;
}

function _std_canonEmail_(email, aliasMap){
  const e = String(email || '').trim().toLowerCase();
  if (!e) return '';
  return aliasMap && aliasMap.has(e) ? aliasMap.get(e) : e;
}

function _std_parseDate_(v){
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())){
    return new Date(v.getFullYear(), v.getMonth(), v.getDate());
  }
  const s = String(v || '').trim();
  if (!s) return null;
  // yyyy-mm-dd
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m){
    const d = new Date(+m[1], +m[2]-1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  // M/D/YYYY (Sheets export típico)
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m){
    const d = new Date(+m[3], +m[1]-1, +m[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  // DD-MM-YYYY o MM-DD-YYYY (ambiguo): preferimos MM-DD-YYYY
  m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (m){
    const d = new Date(+m[3], +m[1]-1, +m[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function _std_asDate_(d){
  if (!d) return '';
  if (Object.prototype.toString.call(d) === '[object Date]') return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dd = new Date(d);
  return isNaN(dd.getTime()) ? '' : new Date(dd.getFullYear(), dd.getMonth(), dd.getDate());
}

function _std_readRoster_(rosterSh){
  const map = new Map();
  const lastRow = rosterSh.getLastRow();
  if (lastRow < 2) return map;
  const lastCol = rosterSh.getLastColumn();
  const vals = rosterSh.getRange(1,1,lastRow,lastCol).getValues();
  const hdr = vals[0].map(x=>String(x||'').trim().toLowerCase());
  const iEmail = hdr.indexOf('canonical email');
  const iTeam  = hdr.indexOf('team');
  const iName  = hdr.indexOf('name');
  const iStart = hdr.indexOf('start date');
  const iActive= hdr.indexOf('active');
  const iFirst = hdr.indexOf('first seen');
  const iLast  = hdr.indexOf('last seen');
  const iSwipes= hdr.indexOf('swipes');
  const iNotes = hdr.indexOf('notes');
  for (let r=1;r<vals.length;r++){
    const email = String((iEmail>=0? vals[r][iEmail] : vals[r][0]) || '').trim().toLowerCase();
    if (!email) continue;
    const team = _std_normTeam_((iTeam>=0? vals[r][iTeam] : vals[r][1]) || '');
    const name = String((iName>=0? vals[r][iName] : vals[r][2]) || '').trim();
    const startDate = (iStart>=0) ? _std_parseDate_(vals[r][iStart]) : null;
    const activeRaw = (iActive>=0) ? String(vals[r][iActive]||'').trim().toLowerCase() : 'true';
    const active = !(activeRaw === 'false' || activeRaw === '0' || activeRaw === 'no');
    const firstSeen = (iFirst>=0) ? _std_parseDate_(vals[r][iFirst]) : null;
    const lastSeen = (iLast>=0) ? _std_parseDate_(vals[r][iLast]) : null;
    const swipes = (iSwipes>=0) ? Number(vals[r][iSwipes] || 0) : 0;
    const notes = (iNotes>=0) ? String(vals[r][iNotes]||'') : '';
    map.set(email, { email, team, name, startDate, active, firstSeen, lastSeen, swipes, notes });
  }
  return map;
}

function _std_log_(action, details){
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = _std_getOrCreateSheet_(ss, STD.SHEETS.OPS_LOG, true, ['Timestamp','Action','Details']);
    sh.appendRow([new Date(), String(action||''), String(details||'')]);
  } catch(e){
    // no-op
  }
}


