
/************  Ingesta automática WeWork → Entries (Asistencia)  ************/

// CONFIGURATION: Set these values using setupIngestion() or manually in Script Properties
// These are default values used only during initial setup
const DEFAULT_TARGET_SSID = 'YOUR_GOOGLE_SHEET_ID_HERE';
const DEFAULT_INBOX_FOLDER_ID = 'YOUR_DRIVE_FOLDER_ID_HERE';
const DEFAULT_GMAIL_SENDER = 'sender@wework.com';

const TZ = 'America/Mexico_City';
const TEAMS_ALLOWED = new Set(['HVO', 'Sales', 'CA', 'Support']);
const WEWORK_HEADER_ALIASES = {
  name: ['user name', 'name', 'full name', 'member name', 'member', 'employee name'],
  email: ['user email', 'email', 'member email', 'user email address', 'email address', 'e mail'],
  date: [
    'keycard swipe date (local)',
    'keycard swipe date',
    'keycard swipe date (timezone)',
    'keycard swipe date (timezone corrected)',
    'swipe date'
  ],
  time: [
    'keycard swipe at time (local)',
    'keycard swipe time (local)',
    'keycard swipe at time',
    'keycard swipe time',
    'keycard swipe at time (machine local)',
    'keycard swipe at time (local) - 12 hr format',
    'keycard swipe at time (local) - 24 hr format',
    'keycard swipe at time (local) 12 hr format',
    'keycard swipe at time (local) 24 hr format',
    'swipe time'
  ]
};
const WEWORK_DATETIME_ALIASES = [
  'keycard swipe at',
  'keycard swipe datetime',
  'keycard swipe date time',
  'keycard swipe date/time',
  'swipe datetime',
  'swipe date time',
  'swipe date/time',
  'timestamp'
];
const WEWORK_COUNT_ALIASES = [
  'count of swipes',
  'swipe count',
  'count of unique locations swiped into'
];
const SH_ENTRIES = 'Entries';
const SH_ROSTER = 'Roster'; // opcional: fuente de verdad (más confiable) para Team/StartDate/Active
const SH_SCHEDULES = 'Schedules';
const GMAIL_LABEL_DONE = 'Ingested-WeWork';
const GMAIL_LOOKBACK_DAYS = 7;
const GMAIL_FETCH_LIMIT = 30;
const GMAIL_QUERY = 'has:attachment';
const PROP = {
  TARGET_SSID: 'INGEST_TARGET_SSID',
  INBOX_ID: 'INGEST_INBOX_FOLDER',
  GMAIL_SENDER: 'INGEST_GMAIL_SENDER',
  PROCESSED: 'INGEST_PROCESSED_IDS',
  GMAIL_MSGS: 'INGEST_GMAIL_MSG_IDS',
  EMAIL_ALIASES: 'INGEST_EMAIL_ALIAS_MAP',
};

// ── Firestore dual-write ──
// Set this to your Firebase project ID to enable Firestore writes alongside Sheets.
// Leave as empty string '' to disable Firestore writes (Sheet-only mode).
const FIRESTORE_PROJECT_ID = 'your-firebase-project';
const FIRESTORE_BATCH_SIZE = 450;

// ---------------------------------------------------------------------------
// Ingest QA / Auditoría (confianza sin revisar todo a mano)
// ---------------------------------------------------------------------------
const SH_INGEST_AUDIT = 'IngestAudit';
const SH_INGEST_AUDIT_SAMPLES = 'IngestAuditSamples';
const ENABLE_INGEST_AUDIT = true;
const INGEST_AUDIT_SAMPLE_SIZE = 30; // filas (email+date) verificadas al azar por corrida
const INGEST_AUDIT_TIME_TOL_MIN = 0.25; // tolerancia (min) para comparar tiempos (~15s)

// ---------------------------------------------------------------------------
// SETUP
// ---------------------------------------------------------------------------
/**
 * Initial setup function - run this once to configure the ingestion system.
 *
 * IMPORTANT: Before running, update the DEFAULT_* constants at the top of this file
 * with your actual Google Sheet ID, Drive Folder ID, and Gmail sender.
 *
 * Alternatively, you can set these properties manually:
 * PropertiesService.getScriptProperties().setProperty('INGEST_TARGET_SSID', 'your-sheet-id');
 * PropertiesService.getScriptProperties().setProperty('INGEST_INBOX_FOLDER', 'your-folder-id');
 * PropertiesService.getScriptProperties().setProperty('INGEST_GMAIL_SENDER', 'sender@wework.com');
 */
function setupIngestion() {
  const props = PropertiesService.getScriptProperties();

  // Only set if not already configured (prevents accidental overwrites)
  if (!props.getProperty(PROP.TARGET_SSID)) {
    if (DEFAULT_TARGET_SSID === 'YOUR_GOOGLE_SHEET_ID_HERE') {
      throw new Error('Please update DEFAULT_TARGET_SSID in the code before running setupIngestion()');
    }
    props.setProperty(PROP.TARGET_SSID, DEFAULT_TARGET_SSID);
  }

  if (!props.getProperty(PROP.INBOX_ID)) {
    if (DEFAULT_INBOX_FOLDER_ID === 'YOUR_DRIVE_FOLDER_ID_HERE') {
      throw new Error('Please update DEFAULT_INBOX_FOLDER_ID in the code before running setupIngestion()');
    }
    props.setProperty(PROP.INBOX_ID, DEFAULT_INBOX_FOLDER_ID);
  }

  if (!props.getProperty(PROP.GMAIL_SENDER)) {
    props.setProperty(PROP.GMAIL_SENDER, DEFAULT_GMAIL_SENDER);
  }

  _ensureEntriesHeaderAndFormats_();
  _ensureAliasSheet_();

  Logger.log('OK: setupIngestion() listo.');
  Logger.log('Configured properties:');
  Logger.log('  TARGET_SSID: ' + props.getProperty(PROP.TARGET_SSID));
  Logger.log('  INBOX_ID: ' + props.getProperty(PROP.INBOX_ID));
  Logger.log('  GMAIL_SENDER: ' + props.getProperty(PROP.GMAIL_SENDER));
}

// ---------------------------------------------------------------------------
// PRINCIPAL
// ---------------------------------------------------------------------------
function ingestNow() {
  const trace = [];
  const tsStart = Date.now();
  const ssid = PropertiesService.getScriptProperties().getProperty(PROP.TARGET_SSID);
  const folderId = PropertiesService.getScriptProperties().getProperty(PROP.INBOX_ID);
  if (!ssid) throw new Error('Falta TARGET_SSID.');
  if (!folderId) throw new Error('Falta INBOX_FOLDER_ID.');

  const folder = DriveApp.getFolderById(folderId);
  const aliasMapObj = _readAliasMap_(ssid);
  const aliasMapEmail = aliasMapObj.byEmail;
  const aliasMapName = aliasMapObj.byName;
  // Preferir roster explícito (Sheet "Roster") si existe; si no, fallback a derivarlo de Entries.
  const roster = _readRosterFromRosterSheet_(ssid, aliasMapEmail) || _readRosterFromEntries_(ssid);
  trace.push(`ALIAS_MAP_EMAIL=${aliasMapEmail.size}`);
  trace.push(`ALIAS_MAP_NAME=${aliasMapName.size}`);
  trace.push(`ROSTER_SIZE=${roster.size}`);

  // Si no hay archivos en la carpeta, intentar buscar en Gmail
  let files = _getUnprocessedFiles_(folderId);
  const gmailFiles = _fetchFromGmail_(folder);
  if (gmailFiles.length) {
    files = files.concat(gmailFiles);
  }
  trace.push(`FILES_FOLDER=${files.length - gmailFiles.length}`);
  trace.push(`FILES_GMAIL=${gmailFiles.length}`);

  if (!files.length) {
    Logger.log('No hay archivos nuevos.');
    trace.push('NO_FILES');
    _appendTraceRow_(ssid, tsStart, trace);
    return;
  }

  const allRecords = [];
  const fileAudits = [];
  for (const f of files) {
    try {
      const res = _processFile_(f, aliasMapEmail, aliasMapName);
      const recs = (res && res.records) ? res.records : (Array.isArray(res) ? res : []);
      if (res && res.audit) fileAudits.push(res.audit);
      allRecords.push(...recs);
    } catch (e) {
      Logger.log(`Error procesando ${f.getName()}: ${e}`);
    }
  }
  trace.push(`FILES_TOTAL=${files.length}`);
  trace.push(`RECS_RAW=${allRecords.length}`);
  if (fileAudits.length){
    const sumTotal = fileAudits.reduce((a,x)=>a+(Number(x.totalRows||0)||0),0);
    const sumValid = fileAudits.reduce((a,x)=>a+(Number(x.validRows||0)||0),0);
    const sumBad   = fileAudits.reduce((a,x)=>a+(Number(x.discarded||0)||0),0);
    trace.push(`FILE_ROWS_TOTAL=${sumTotal}`);
    trace.push(`FILE_ROWS_VALID=${sumValid}`);
    trace.push(`FILE_ROWS_DISCARDED=${sumBad}`);
  }

  if (!allRecords.length) {
    Logger.log('No se extrajeron filas válidas.');
    _markProcessed_(files);
    trace.push('NO_VALID_ROWS');
    _appendTraceRow_(ssid, tsStart, trace);
    return;
  }

  // Si faltó hora en WeWork, usar Schedules (por persona o equipo)
  const schedules = _readSchedules_(ssid);
  const schedRes = _applySchedulesToImputedTimes_(allRecords, roster, schedules);
  trace.push(`SCHED_IMPUTED=${schedRes.imputed}`);
  trace.push(`SCHED_MISSING=${schedRes.missing}`);

  const earliest = _groupEarliestByPersonDay_(allRecords);
  const rows = _buildEntryRows_(earliest, roster);
  trace.push(`EARLIEST=${earliest.length}`);
  trace.push(`ROWS=${rows.length}`);
  trace.push(`TARGET=${ssid}`);

  // Extra: conteos de cobertura (para confianza)
  let inRoster=0, outRoster=0, beforeStart=0;
  earliest.forEach(r=>{
    const info = roster.get(r.email);
    if (!info){ outRoster++; return; }
    inRoster++;
    if (info.startDate && r.date < info.startDate) beforeStart++;
  });
  trace.push(`IN_ROSTER=${inRoster}`);
  trace.push(`OUT_ROSTER=${outRoster}`);
  trace.push(`BEFORE_START=${beforeStart}`);

  if (rows.length) {
    const up = _upsertEntries_(ssid, rows) || {};
    Logger.log(`OK ${rows.length} filas válidas escritas.`);
    trace.push('UPSERT=OK');
    if (up && (up.updated || up.added)){
      trace.push(`UPSERT_UPDATED=${up.updated||0}`);
      trace.push(`UPSERT_ADDED=${up.added||0}`);
    }

    // Dual-write: also push to Firestore (if configured)
    const fsResult = _upsertEntriesToFirestore_(earliest, roster);
    if (fsResult.skipped){
      trace.push('FIRESTORE=SKIPPED');
    } else {
      trace.push(`FIRESTORE_WRITTEN=${fsResult.written}`);
      if (fsResult.errors) trace.push(`FIRESTORE_ERRORS=${fsResult.errors}`);
      Logger.log(`Firestore: ${fsResult.written} written, ${fsResult.errors} errors.`);
    }
    if (ENABLE_INGEST_AUDIT){
      try {
        _auditIngestWrite_(ssid, {
          tsStart,
          filesTotal: files.length,
          filesGmail: gmailFiles.length,
          filesFolder: Math.max(0, files.length - gmailFiles.length),
          rosterSize: roster.size,
          aliasEmailSize: aliasMapEmail.size,
          aliasNameSize: aliasMapName.size,
          allRecordsCount: allRecords.length,
          earliestCount: earliest.length,
          rowsCount: rows.length,
          inRoster,
          outRoster,
          beforeStart,
          fileAudits,
          upsert: up
        });
      } catch(aerr){
        Logger.log('IngestAudit error: ' + aerr);
      }
    }
  } else {
    Logger.log('No hubo filas válidas del roster.');
    trace.push('UPSERT=SKIPPED');
  }

  _markProcessed_(files);
  trace.push(`FILES_MARKED=${files.length}`);
  _appendTraceRow_(ssid, tsStart, trace);
}

// ---------------------------------------------------------------------------
// Auditoría: valida (por muestreo) que lo escrito a Entries coincide con lo calculado
// ---------------------------------------------------------------------------
function _ensureIngestAuditSheets_(ssid){
  const ss = SpreadsheetApp.openById(ssid);
  let sh = ss.getSheetByName(SH_INGEST_AUDIT);
  if (!sh){
    sh = ss.insertSheet(SH_INGEST_AUDIT);
    sh.getRange(1,1,1,18).setValues([[
      'Timestamp','DurationSec','FilesTotal','FilesFolder','FilesGmail',
      'FileRowsTotal','FileRowsValid','FileRowsDiscarded',
      'RosterSize','RawRecords','Earliest','RowsWritten','Updated','Added',
      'SampleSize','SampleMismatches','SampleMissing','Notes'
    ]]);
  }
  let shS = ss.getSheetByName(SH_INGEST_AUDIT_SAMPLES);
  if (!shS){
    shS = ss.insertSheet(SH_INGEST_AUDIT_SAMPLES);
    shS.getRange(1,1,1,10).setValues([[
      'Run Timestamp','RowType','Email','DateISO','ExpectedTeam','ActualTeam','ExpectedTime','ActualTime','Match','Reason'
    ]]);
  }
  return { ss, sh, shS };
}

function _fmtISO_(d){
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

function _fmtTime_(minutes){
  if (minutes == null || isNaN(minutes)) return '';
  const h = Math.floor(minutes/60);
  const m = Math.floor(minutes%60);
  const s = Math.round((minutes*60)%60);
  const ap = h>=12?'PM':'AM';
  const hh = (h%12)||12;
  return `${hh}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')} ${ap}`;
}

function _auditIngestWrite_(ssid, info){
  const { ss, sh, shS } = _ensureIngestAuditSheets_(ssid);
  const dur = ((Date.now() - Number(info.tsStart||Date.now()))/1000);

  const fileRowsTotal = Array.isArray(info.fileAudits) ? info.fileAudits.reduce((a,x)=>a+(Number(x.totalRows||0)||0),0) : 0;
  const fileRowsValid = Array.isArray(info.fileAudits) ? info.fileAudits.reduce((a,x)=>a+(Number(x.validRows||0)||0),0) : 0;
  const fileRowsBad   = Array.isArray(info.fileAudits) ? info.fileAudits.reduce((a,x)=>a+(Number(x.discarded||0)||0),0) : 0;

  const up = info.upsert || {};
  const touches = Array.isArray(up.touches) ? up.touches.slice() : [];
  const sampleN = Math.min(INGEST_AUDIT_SAMPLE_SIZE, touches.length);
  _shuffle_(touches);
  const sample = touches.slice(0, sampleN);

  // Leer actual por muestreo
  const entriesSh = ss.getSheetByName(SH_ENTRIES);
  if (!entriesSh) throw new Error('No existe Entries para auditoría');
  const hdr = entriesSh.getRange(1,1,1,8).getValues()[0];
  const iTeam = hdr.indexOf('Team');
  const iDate = hdr.indexOf('Date');
  const iTime = hdr.indexOf('Earliest Swipe Time');
  const iEmail = hdr.indexOf('Email');
  if (iTeam<0 || iDate<0 || iTime<0 || iEmail<0) throw new Error('Entries: headers no estándar');

  let mismatches = 0;
  let missing = 0;
  const sampleRowsOut = [];

  sample.forEach(t => {
    const rowIndex = Number(t.rowIndex||0);
    if (!rowIndex) return;
    const row = entriesSh.getRange(rowIndex, 1, 1, 8).getValues()[0];
    const emailA = String(row[iEmail]||'').trim().toLowerCase();
    const dateA = (row[iDate] instanceof Date) ? _fmtISO_(row[iDate]) : _fmtISO_(_toDateFromExcelCell_(row[iDate]));
    const teamA = String(row[iTeam]||'').trim();
    const minutesA = _toMinutesFromExcelCell_(row[iTime]);

    const okEmail = emailA && t.email === emailA;
    const okDate = dateA && t.dateISO === dateA;
    const okTeam = t.team && (String(t.team).toUpperCase() === String(teamA).toUpperCase());
    const okTime = (t.minutes!=null && minutesA!=null) ? (Math.abs(Number(t.minutes) - Number(minutesA)) <= INGEST_AUDIT_TIME_TOL_MIN) : false;

    let ok = okEmail && okDate && okTeam && okTime;
    let reason = '';
    if (!emailA || !dateA){
      ok = false;
      reason = 'Row missing email/date';
    } else if (!okEmail) reason = 'Email mismatch';
    else if (!okDate) reason = 'Date mismatch';
    else if (!okTeam) reason = 'Team mismatch';
    else if (!okTime) reason = 'Time mismatch';

    if (!emailA || !dateA) missing++;
    if (!ok) mismatches++;

    sampleRowsOut.push([
      new Date(),
      t.kind || '',
      t.email || '',
      t.dateISO || '',
      t.team || '',
      teamA || '',
      _fmtTime_(t.minutes),
      _fmtTime_(minutesA),
      ok ? 'TRUE' : 'FALSE',
      reason
    ]);
  });

  if (sampleRowsOut.length){
    shS.getRange(shS.getLastRow()+1, 1, sampleRowsOut.length, 10).setValues(sampleRowsOut);
  }

  const notes = `inRoster=${info.inRoster||0} outRoster=${info.outRoster||0} beforeStart=${info.beforeStart||0}`;
  sh.appendRow([
    new Date(),
    Number(dur.toFixed(3)),
    Number(info.filesTotal||0),
    Number(info.filesFolder||0),
    Number(info.filesGmail||0),
    fileRowsTotal,
    fileRowsValid,
    fileRowsBad,
    Number(info.rosterSize||0),
    Number(info.allRecordsCount||0),
    Number(info.earliestCount||0),
    Number(info.rowsCount||0),
    Number(up.updated||0),
    Number(up.added||0),
    Number(sampleN||0),
    Number(mismatches||0),
    Number(missing||0),
    notes
  ]);
}

function _shuffle_(arr){
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

function ingestFromGmailAndRun() {
  const folderId = PropertiesService.getScriptProperties().getProperty(PROP.INBOX_ID);
  if (!folderId) throw new Error('Falta INBOX_FOLDER_ID.');
  const folder = DriveApp.getFolderById(folderId);
  const added = _fetchFromGmail_(folder);
  Logger.log(`Gmail -> Drive: ${added.length} archivo(s).`);
  ingestNow();
}

function _appendTraceRow_(ssid, tsStart, trace){
  try {
    const ss = SpreadsheetApp.openById(ssid);
    const sheetName = 'IngestLog';
    let sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ss.insertSheet(sheetName);
      sh.getRange(1,1,1,6).setValues([[
        'Timestamp','DurationSec','RosterSize','Files','Event','Details'
      ]]);
    }
    const duration = ((Date.now() - tsStart)/1000).toFixed(3);
    const aliasLineEmail = trace.find(t=>t.startsWith('ALIAS_MAP_EMAIL=')) || 'ALIAS_MAP_EMAIL=0';
    const aliasLineName = trace.find(t=>t.startsWith('ALIAS_MAP_NAME=')) || 'ALIAS_MAP_NAME=0';
    const filesFolder = trace.find(t=>t.startsWith('FILES_FOLDER=')) || 'FILES_FOLDER=0';
    const filesGmail = trace.find(t=>t.startsWith('FILES_GMAIL=')) || 'FILES_GMAIL=0';
    const rows = trace.find(t=>t.startsWith('ROWS=')) || 'ROWS=0';
    const event = trace.find(t=>t.startsWith('UPSERT=')) || (trace.includes('NO_FILES')?'NO_FILES':'COMPLETE');
    const row = [
      new Date(),
      Number(duration),
      `${aliasLineEmail} ${aliasLineName} | ${trace.join(' | ')}`,
      `${filesFolder}|${filesGmail}|${rows.split('=')[1]||'0'}`,
      event,
      `${aliasLineEmail} ${aliasLineName} | ${trace.join(' | ')}`
    ];
    sh.appendRow(row);
  } catch(err){
    Logger.log('Error escribiendo IngestLog: ' + err);
  }
}

function _ensureAliasSheet_(){
  try {
    const ssid = PropertiesService.getScriptProperties().getProperty(PROP.TARGET_SSID);
    if (!ssid) { Logger.log('_ensureAliasSheet_: TARGET_SSID no configurado'); return; }
    const ss = SpreadsheetApp.openById(ssid);
    let sh = ss.getSheetByName('EmailAliases');
    if (!sh) {
      sh = ss.insertSheet('EmailAliases');
      sh.getRange(1,1,1,4).setValues([[
        'Alias Email','Alias Name','Canonical Email','Notes'
      ]]);
    } else {
      const headerRange = sh.getRange(1,1,1,Math.max(4, sh.getLastColumn()));
      const header = headerRange.getValues()[0].map(x=>String(x||'').trim().toLowerCase());
      const hasAliasEmail = header.includes('alias email');
      const hasAliasName = header.includes('alias name');
      const hasCanonical = header.includes('canonical email');
      if (!hasAliasEmail || !hasAliasName || !hasCanonical) {
        sh.insertColumns(1, Math.max(0, 4 - sh.getLastColumn()));
        sh.getRange(1,1,1,4).setValues([[
          'Alias Email','Alias Name','Canonical Email','Notes'
        ]]);
      }
    }
  } catch(err) {
    Logger.log('Error asegurando EmailAliases: ' + err);
  }
}

function _readAliasMap_(ssid){
  const result = { byEmail:new Map(), byName:new Map() };
  try {
    const ss = SpreadsheetApp.openById(ssid);
    const sh = ss.getSheetByName('EmailAliases');
    if (!sh) return result;
    const lastRow = sh.getLastRow();
    if (lastRow < 2) return result;
    const lastCol = Math.max(3, sh.getLastColumn());
    const header = sh.getRange(1,1,1,lastCol).getValues()[0].map(x=>String(x||'').trim().toLowerCase());
    const idxAliasEmail = header.indexOf('alias email');
    const idxAliasName = header.indexOf('alias name');
    const idxCanonical = header.indexOf('canonical email');
    if (idxCanonical < 0) return result;
    const vals = sh.getRange(2,1,lastRow-1,lastCol).getValues();
    vals.forEach(row=>{
      const canonical = String(row[idxCanonical]||'').trim().toLowerCase();
      if (!canonical) return;
      if (idxAliasEmail >= 0){
        const aliasEmail = String(row[idxAliasEmail]||'').trim().toLowerCase();
        if (aliasEmail) result.byEmail.set(aliasEmail, canonical);
      }
      if (idxAliasName >= 0){
        const aliasName = String(row[idxAliasName]||'').trim().toLowerCase();
        if (aliasName) result.byName.set(aliasName, canonical);
      }
    });
  } catch(err) {
    Logger.log('Error leyendo EmailAliases: ' + err);
  }
  return result;
}

function _resolveEmailAlias_(email, name, aliasByEmail, aliasByName){
  const keyEmail = String(email||'').trim().toLowerCase();
  const keyName = String(name||'').trim().toLowerCase();
  if (!keyEmail && !keyName) return keyEmail;
  if (keyEmail && aliasByEmail.has(keyEmail)) return aliasByEmail.get(keyEmail);
  if (keyName && aliasByName.has(keyName)) return aliasByName.get(keyName);
  return keyEmail;
}

// ---------------------------------------------------------------------------
// Gmail helpers
// ---------------------------------------------------------------------------
function _fetchFromGmail_(targetFolder) {
  const label = _ensureGmailLabel_();
  const gmailSender = PropertiesService.getScriptProperties().getProperty(PROP.GMAIL_SENDER);
  if (!gmailSender) {
    Logger.log('GMAIL_SENDER not configured. Skipping Gmail fetch.');
    return [];
  }
  const since = new Date(Date.now() - GMAIL_LOOKBACK_DAYS * 86400000);
  const sinceStr = Utilities.formatDate(since, 'GMT', 'yyyy/MM/dd');
  const query = `from:${gmailSender} ${GMAIL_QUERY} after:${sinceStr}`;
  const threads = GmailApp.search(query, 0, GMAIL_FETCH_LIMIT);
  if (!threads.length) return [];

  const processed = _getProcessedMessageSet_();
  const newFiles = [];

  threads.forEach(thread => {
    const messages = thread.getMessages();
    messages.forEach(message => {
      const msgId = message.getId();
      if (processed.has(msgId)) return;

      const attachments = message.getAttachments({ includeInlineImages: false, includeAttachments: true }) || [];
      attachments.forEach(att => {
        if (!att) return;
        const name = att.getName() || 'attachment';
        if (!/\.xlsx?$/i.test(name)) return;
        const blob = att.copyBlob();
        blob.setName(name);
        const file = targetFolder.createFile(blob);
        newFiles.push(file);
      });

      processed.add(msgId);
      try { message.markRead(); } catch(e) {}
      try { if (label) message.addLabel(label); } catch(e) {}
    });
  });

  _storeProcessedMessageSet_(processed);
  return newFiles;
}

function _ensureGmailLabel_(){
  try {
    let label = GmailApp.getUserLabelByName(GMAIL_LABEL_DONE);
    if (!label) label = GmailApp.createLabel(GMAIL_LABEL_DONE);
    return label;
  } catch(e) {
    Logger.log('Advertencia: no se pudo asegurar label Gmail: ' + e);
    return null;
  }
}

function _getProcessedMessageSet_(){
  const raw = PropertiesService.getScriptProperties().getProperty(PROP.GMAIL_MSGS);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr);
  } catch(e) {
    Logger.log('Procesados Gmail corruptos, reiniciando.');
  }
  return new Set();
}

function _storeProcessedMessageSet_(set){
  try {
    const arr = Array.from(set);
    PropertiesService.getScriptProperties().setProperty(PROP.GMAIL_MSGS, JSON.stringify(arr));
  } catch(e) {
    Logger.log('Error guardando mensajes procesados: ' + e);
  }
}

// ---------------------------------------------------------------------------
// Procesamiento de archivos XLS
// ---------------------------------------------------------------------------
function _processFile_(file, aliasMapEmail, aliasMapName) {
  const gsheet = Drive.Files.copy(
    { mimeType: MimeType.GOOGLE_SHEETS, title: `CONV_${file.getName()}` },
    file.getId()
  );
  let ss = null;
  try {
    ss = SpreadsheetApp.openById(gsheet.id);
    if (ss.getSpreadsheetTimeZone && ss.getSpreadsheetTimeZone() !== TZ) {
      try { ss.setSpreadsheetTimeZone(TZ); } catch(e) {}
    }
  } catch(e) {
    if (Drive.Files && Drive.Files.remove) {
      try { Drive.Files.remove(gsheet.id); } catch(err) {}
    }
    ss = SpreadsheetApp.openById(gsheet.id);
  }
  const sheets = ss.getSheets();
  const primarySheet = sheets.find(sh => /keycard\s*swipes?\s*all/i.test(sh.getName()));
  const ordered = primarySheet ? [primarySheet, ...sheets.filter(sh => sh !== primarySheet)] : sheets;
  const errors = [];
  for (const sh of ordered){
    try {
      const res = _readWeWorkSheet_(sh, aliasMapEmail, aliasMapName);
      const recs = (res && res.records) ? res.records : (Array.isArray(res) ? res : []);
      const audit = (res && res.audit) ? res.audit : null;
      const sheetName = sh.getName ? sh.getName() : '(sin nombre)';
      Logger.log('FILE "' + file.getName() + '" -> usando hoja "' + sheetName +
        '" (' + recs.length + ' registros válidos)');
      try { Drive.Files.remove(gsheet.id); } catch(e) {}
      return {
        records: recs,
        audit: Object.assign({ fileName: file.getName(), fileId: file.getId() }, audit || {})
      };
    } catch(err){
      errors.push({ sheet: sh.getName ? sh.getName() : '(sin nombre)', err });
    }
  }
  const names = errors.map(x => `${x.sheet}: ${x.err && x.err.message ? x.err.message : x.err}`).join(' | ');
  try { Drive.Files.remove(gsheet.id); } catch(e) {}
  throw new Error('No se encontró hoja compatible en el archivo. Detalles: ' + names);
}

function _readWeWorkSheet_(sheet, aliasMapEmail, aliasMapName) {
  const vals = sheet.getDataRange().getValues();
  if (!vals || vals.length < 2) throw new Error('Sin datos.');

  const headerInfo = _findWeWorkHeader_(vals);
  if (!headerInfo) {
    throw new Error('No se hallaron columnas esperadas (name, email, date, time).');
  }

  const { rowIndex, indices } = headerInfo;
  const {
    name: iName,
    email: iEmail,
    date: iDate,
    time: iTime,
    datetime: iDateTime,
    timeImputed
  } = indices;

  const out = [];
  let totalRows = 0;
  let discarded = 0;
  let skippedBlank = 0;
  for (let r = rowIndex + 1; r < vals.length; r++) {
    const rawRow = vals[r];
    const hasValues = rawRow && rawRow.some(cell => String(cell||'').trim());
    if (!hasValues){
      skippedBlank++;
      continue;
    }
    totalRows++;
    const name = vals[r][iName];
    const email = _normalizeWeWorkEmail_(vals[r][iEmail]);
    const d = (iDate != null && iDate >= 0) ? vals[r][iDate] : null;
    const t = (iTime != null && iTime >= 0) ? vals[r][iTime] : null;
    const dt = (iDateTime != null && iDateTime >= 0) ? vals[r][iDateTime] : null;
    if (!name || !email || (!d && !t && !dt)){
      _warn_('WeWork fila descartada '+(r+1)+' -> datos incompletos: name='+name+', email='+email+', date='+d+', time='+t+', datetime='+dt);
      discarded++;
      continue;
    }

    let dateObj = _toDateFromExcelCell_(d);
    let minutes = _toMinutesFromExcelCell_(t);
    if ((dateObj == null || minutes == null) && dt != null && dt !== ''){
      const dateFromDT = _toDateFromExcelCell_(dt);
      const minutesFromDT = _toMinutesFromExcelCell_(dt);
      if (dateObj == null) dateObj = dateFromDT;
      if (minutes == null) minutes = minutesFromDT;
    }
    if ((minutes == null || isNaN(minutes)) && timeImputed && dateObj){
      minutes = 0; // sin hora real: usar 00:00 para no descartar fila
    }
    if (!dateObj || minutes == null){
      _warn_('WeWork fila descartada '+(r+1)+' -> fecha/hora inválida: date='+d+', time='+t+', datetime='+dt);
      discarded++;
      continue;
    }
    const canonicalEmail = aliasMapEmail.get(email) || email;
    const canonicalName = aliasMapName.get(name.toLowerCase()) || name;
    out.push({ name: canonicalName, email: canonicalEmail, date: dateObj, minutes, timeImputed: !!timeImputed });
  }
  return {
    records: out,
    audit: {
      sheetName: sheet.getName ? sheet.getName() : '',
      totalRows,
      validRows: out.length,
      discarded,
      skippedBlank
    }
  };
}

function _findWeWorkHeader_(rows){
  const maxScan = Math.min(rows.length, 30);
  for (let r = 0; r < maxScan; r++){
    const raw = rows[r];
    const hasValues = raw.some(cell => String(cell||'').trim());
    if (!hasValues) continue;
    const canon = raw.map(_canonWeWorkHeader_);
    const indices = {};
    let ok = true;
    const required = ['name', 'email'];
    required.forEach(key => {
      let idx = _findAliasIndex_(canon, WEWORK_HEADER_ALIASES[key]);
      if (idx < 0) idx = _findHeaderIndexByScore_(canon, key);
      if (idx < 0) ok = false;
      indices[key] = idx;
    });
    if (!ok) continue;

    let idxDate = _findAliasIndex_(canon, WEWORK_HEADER_ALIASES.date);
    if (idxDate < 0) idxDate = _findHeaderIndexByScore_(canon, 'date');
    let idxTime = _findAliasIndex_(canon, WEWORK_HEADER_ALIASES.time);
    if (idxTime < 0) idxTime = _findHeaderIndexByScore_(canon, 'time');
    let idxDateTime = _findAliasIndex_(canon, WEWORK_DATETIME_ALIASES);
    if (idxDateTime < 0) idxDateTime = _findHeaderIndexByScore_(canon, 'datetime');
    let idxCount = _findAliasIndex_(canon, WEWORK_COUNT_ALIASES);

    if (idxDate < 0 && idxDateTime >= 0) idxDate = idxDateTime;
    if (idxTime < 0 && idxDateTime >= 0) idxTime = idxDateTime;

    let timeImputed = false;
    if (idxDate >= 0 && idxTime < 0 && idxCount >= 0){
      idxTime = idxDate;
      timeImputed = true;
    }
    if (idxDate < 0 || idxTime < 0) continue;

    indices.date = idxDate;
    indices.time = idxTime;
    if (idxDateTime >= 0) indices.datetime = idxDateTime;
    if (timeImputed) indices.timeImputed = true;

    const rawHeaders = rows[r];
    const colLog = Object.keys(indices).map(k => {
      if (k === 'timeImputed') return 'timeImputed=true';
      const ci = indices[k];
      return k + '=col' + ci + '("' + String(rawHeaders[ci] || '') + '")';
    }).join(', ');
    Logger.log('HEADER MATCH row ' + r + ': ' + colLog);

    return { rowIndex: r, indices };
  }
  try {
    const preview = [];
    for (let r = 0; r < maxScan; r++){
      const raw = rows[r];
      const mapped = raw
        .map((cell, idx) => {
          const c = _canonWeWorkHeader_(cell);
          return c ? `${idx}:${c}` : '';
        })
        .filter(Boolean);
      if (mapped.length) preview.push(`row${r}=>${mapped.join('|')}`);
    }
    if (preview.length){
      Logger.log('WeWork header no match. Preview primeras filas: ' + preview.slice(0,5).join(' || '));
    }
  } catch(err){
    Logger.log('WeWork header debug error: ' + err);
  }
  return null;
}

function _findAliasIndex_(row, aliases){
  for (const alias of aliases){
    const aliasCanon = _canonWeWorkHeader_(alias);
    for (let i=0; i<row.length; i++){
      const cell = row[i];
      if (!cell) continue;
      if (cell === aliasCanon) return i;
      if (cell.indexOf(aliasCanon) >= 0) return i;
    }
  }
  return -1;
}

function _findHeaderIndexByScore_(row, key){
  let bestIdx = -1;
  let bestScore = 0;
  for (let i=0; i<row.length; i++){
    const cell = row[i];
    if (!cell) continue;
    const score = _scoreWeWorkHeader_(cell, key);
    if (score > bestScore){
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore >= 2 ? bestIdx : -1;
}

function _scoreWeWorkHeader_(cell, key){
  const c = String(cell || '');
  if (!c) return 0;
  const has = token => c.indexOf(token) >= 0;
  switch (key){
    case 'email': {
      if (!has('email')) return 0;
      let score = 2;
      if (has('user') || has('member')) score += 1;
      if (has('address')) score += 1;
      return score;
    }
    case 'name': {
      if (!has('name')) return 0;
      let score = 2;
      if (has('full') || has('member') || has('user') || has('employee')) score += 1;
      return score;
    }
    case 'date': {
      if (!has('date')) return 0;
      let score = 2;
      if (has('swipe') || has('keycard')) score += 1;
      return score;
    }
    case 'time': {
      if (!has('time')) return 0;
      let score = 2;
      if (has('swipe') || has('keycard')) score += 1;
      return score;
    }
    case 'datetime': {
      let score = 0;
      if (has('datetime') || has('timestamp')) score = 3;
      if (has('date') && has('time')) score = Math.max(score, 3);
      if (has('swipe') && has('at')) score = Math.max(score, 2);
      if (has('keycard') && has('at')) score = Math.max(score, 2);
      return score;
    }
    default:
      return 0;
  }
}

function _canonWeWorkHeader_(value){
  return String(value||'')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'')
    .replace(/[-–—]/g,'-')
    .replace(/[^a-z0-9\-\s]+/g,' ')
    .replace(/\s+/g,' ')
    .trim();
}

function _normalizeWeWorkEmail_(value){
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.indexOf('@') >= 0) return raw;
  const cleaned = raw.replace(/[^a-z0-9@\s.]/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = cleaned.split(' ').filter(Boolean);
  if (tokens.length < 3) return raw;
  const tld = tokens[tokens.length - 1];
  const domain = tokens[tokens.length - 2];
  const local = tokens.slice(0, -2).join('.');
  if (!local || !domain || !tld) return raw;
  if (domain.indexOf('.') >= 0) return `${local}@${domain}`;
  return `${local}@${domain}.${tld}`;
}

// ---------------------------------------------------------------------------
// Schedules (para imputar hora cuando WeWork no la trae)
// ---------------------------------------------------------------------------
function _readSchedules_(ssid){
  const out = { byTeam:new Map(), byEmail:new Map() };
  try {
    const ss = SpreadsheetApp.openById(ssid);
    const sh = ss.getSheetByName(SH_SCHEDULES);
    if (!sh || sh.getLastRow() < 2) return out;
    const lastCol = sh.getLastColumn();
    const hdr = sh.getRange(1,1,1,lastCol).getValues()[0].map(x=>String(x||'').trim().toLowerCase());
    const iFrom = hdr.indexOf('effective from');
    const iStart = hdr.indexOf('start time');
    const iTeam = hdr.indexOf('team');
    const iEmail = hdr.indexOf('email');
    if (iFrom < 0 || iStart < 0) return out;
    const vals = sh.getRange(2,1,sh.getLastRow()-1,lastCol).getValues();
    vals.forEach(r=>{
      const from = _parseScheduleDate_(r[iFrom]);
      const startMin = _toMinutesFromExcelCell_(r[iStart]);
      if (!from || startMin == null) return;
      const team = (iTeam>=0 && r[iTeam]) ? String(r[iTeam]).trim().toUpperCase() : '';
      const email = (iEmail>=0 && r[iEmail]) ? String(r[iEmail]).trim().toLowerCase() : '';
      const rule = { from: _dateOnly_(from), startMin };
      if (email){
        if (!out.byEmail.has(email)) out.byEmail.set(email, []);
        out.byEmail.get(email).push(rule);
      } else if (team){
        if (!out.byTeam.has(team)) out.byTeam.set(team, []);
        out.byTeam.get(team).push(rule);
      }
    });
    out.byEmail.forEach(arr=>arr.sort((a,b)=>a.from-b.from));
    out.byTeam.forEach(arr=>arr.sort((a,b)=>a.from-b.from));
    return out;
  } catch(e){
    Logger.log('Schedules read failed: ' + e);
    return out;
  }
}

function _applySchedulesToImputedTimes_(records, roster, schedules){
  let imputed = 0;
  let missing = 0;
  records.forEach(r=>{
    if (!r || !r.timeImputed) return;
    const email = String(r.email||'').trim().toLowerCase();
    const info = roster.get(email);
    const team = info && info.team ? String(info.team).trim().toUpperCase() : '';
    const startMin = _findScheduleStart_(schedules, email, team, r.date);
    if (startMin == null){
      missing++;
      return;
    }
    r.minutes = startMin;
    imputed++;
  });
  return { imputed, missing };
}

function _findScheduleStart_(schedules, email, team, dateObj){
  const d = _dateOnly_(dateObj);
  if (!d) return null;
  const byEmail = schedules && schedules.byEmail ? schedules.byEmail.get(email) : null;
  const hitEmail = _findLatestRule_(byEmail, d);
  if (hitEmail != null) return hitEmail;
  const byTeam = schedules && schedules.byTeam ? schedules.byTeam.get(team) : null;
  return _findLatestRule_(byTeam, d);
}

function _findLatestRule_(arr, dateObj){
  if (!arr || !arr.length) return null;
  for (let i=arr.length-1;i>=0;i--){
    if (arr[i].from <= dateObj) return arr[i].startMin;
  }
  return null;
}

function _dateOnly_(d){
  if (!(d instanceof Date) || isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function _parseScheduleDate_(v){
  const d = _toDateFromExcelCell_(v);
  if (d) return d;
  const s = String(v||'').trim();
  if (!s) return null;
  const d2 = new Date(s);
  return isNaN(d2.getTime()) ? null : _dateOnly_(d2);
}

// ---------------------------------------------------------------------------
// Parsers de fecha y hora (exactos, sin offset ni redondeo)
// ---------------------------------------------------------------------------
function _toDateFromExcelCell_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return new Date(v.getFullYear(), v.getMonth(), v.getDate());
  }
  if (typeof v === 'number' && !isNaN(v)) {
    const base = new Date(Date.UTC(1899, 11, 30));
    return new Date(base.getTime() + v * 86400000);
  }
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return null;

    // YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
    if (m) return _safeDateFromParts_(+m[1], +m[2], +m[3]);

    // MM/DD/YYYY or MM-DD-YYYY
    m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (m) return _safeDateFromParts_(+m[3], +m[1], +m[2]);

    // DD-Mon-YYYY or DD Mon YYYY (e.g. "15-Feb-2025", "15 Feb 2025")
    const MONTHS = {jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12,
                    ene:1,abr:4,ago:8,dic:12};
    m = s.match(/^(\d{1,2})[-\s]+([a-z]{3,})[,\-\s]+(\d{4})/i);
    if (m) {
      const mon = MONTHS[m[2].toLowerCase().slice(0,3)];
      if (mon) return _safeDateFromParts_(+m[3], mon, +m[1]);
    }

    // Mon DD, YYYY (e.g. "Feb 15, 2025")
    m = s.match(/^([a-z]{3,})[.\s]+(\d{1,2})[,\s]+(\d{4})/i);
    if (m) {
      const mon = MONTHS[m[1].toLowerCase().slice(0,3)];
      if (mon) return _safeDateFromParts_(+m[3], mon, +m[2]);
    }

    // Last resort: let Date.parse try (but validate result)
    const d = new Date(s);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000 && d.getFullYear() < 2100) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
  }
  return null;
}

function _safeDateFromParts_(year, month, day) {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return new Date(year, month - 1, day);
}

// Detecta hora sin perder precisión (7:36:47 a. m. → 7:36:47)
function _toMinutesFromExcelCell_(v) {
  if (v == null || v === '') return null;

  // Caso Date: leer como aparece en TZ
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    const H = v.getHours();
    const M = v.getMinutes();
    const S = v.getSeconds();
    return H*60 + M + (S ? S/60 : 0);
  }

  // Caso número (fracción del día Excel)
  if (typeof v === 'number' && !isNaN(v)) {
    let total = v * 1440;
    total = ((total % 1440) + 1440) % 1440;
    return total;
  }

  // Caso texto
  let s = String(v).toLowerCase();
  s = s.normalize('NFKD')
       .replace(/[\u00A0\u202F]/g, ' ')  // NBSP, NNBSP
       .replace(/[.\u200B]/g, '')
       .replace(/\s+/g, ' ')
       .trim()
       .replace(/\ba\s*m\b/g, 'am')
       .replace(/\bp\s*m\b/g, 'pm');

  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (m) {
    let hh = +m[1], mm = +m[2], ss = +(m[3]||0);
    const ap = (m[4]||'').toLowerCase();
    if (ap === 'pm' && hh < 12) hh += 12;
    if (ap === 'am' && hh === 12) hh = 0;
    return hh*60 + mm + (ss ? ss/60 : 0);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Agrupar earliest real (mínimo minuto del día)
// ---------------------------------------------------------------------------
function _groupEarliestByPersonDay_(records) {
  const byKey = new Map();
  const iso = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');

  records.forEach(r => {
    if (r.minutes == null) return;
    const key = r.email + '||' + iso(r.date);
    const cur = byKey.get(key);
    if (!cur || r.minutes < cur.minutes) byKey.set(key, r);
  });
  return Array.from(byKey.values());
}

// ---------------------------------------------------------------------------
// Roster + escritura
// ---------------------------------------------------------------------------
function _readRosterFromRosterSheet_(ssid, aliasMapEmail){
  try {
    const ss = SpreadsheetApp.openById(ssid);
    const sh = ss.getSheetByName(SH_ROSTER);
    if (!sh || sh.getLastRow() < 2) return null;

    const vals = sh.getDataRange().getValues();
    const hdr = vals[0].map(x=>String(x||'').trim().toLowerCase());

    // Soporta el formato recomendado: Canonical Email | Team | Name | Start Date | Active | ...
    const iEmail = hdr.indexOf('canonical email') >= 0 ? hdr.indexOf('canonical email') : hdr.indexOf('email');
    const iTeam  = hdr.indexOf('team');
    const iName  = hdr.indexOf('name');
    const iStart = hdr.indexOf('start date');
    const iActive= hdr.indexOf('active');
    if (iEmail < 0 || iTeam < 0) return null;

    const roster = new Map();
    for (let r=1;r<vals.length;r++){
      const emailRaw = String(vals[r][iEmail]||'').trim().toLowerCase();
      if (!emailRaw) continue;
      const canonicalEmail = (aliasMapEmail && aliasMapEmail.has(emailRaw)) ? aliasMapEmail.get(emailRaw) : emailRaw;

      const teamRaw = String(vals[r][iTeam]||'').trim();
      const teamUpper = teamRaw ? teamRaw.toUpperCase() : '';
      const allowed = teamUpper ? Array.from(TEAMS_ALLOWED).some(t => t.toUpperCase() === teamUpper) : false;
      if (!allowed) continue;

      const activeRaw = (iActive >= 0) ? String(vals[r][iActive]||'').trim().toLowerCase() : 'true';
      const active = !(activeRaw === 'false' || activeRaw === '0' || activeRaw === 'no');
      if (!active) continue;

      const name = (iName >= 0) ? String(vals[r][iName]||'').trim() : '';
      const sd = (iStart >= 0 && vals[r][iStart] instanceof Date) ? vals[r][iStart] : null;
      roster.set(canonicalEmail, { name, team: teamRaw, startDate: sd });
    }
    return roster;
  } catch(e){
    Logger.log('RosterSheet read failed, fallback to Entries roster. Error: ' + e);
    return null;
  }
}

function _readRosterFromEntries_(ssid) {
  const ss = SpreadsheetApp.openById(ssid);
  const sh = ss.getSheetByName(SH_ENTRIES);
  const vals = sh.getDataRange().getValues();
  const hdr = vals[0].map(x=>String(x||'').trim());
  const iName = hdr.indexOf('Name');
  const iTeam = hdr.indexOf('Team');
  const iEmail = hdr.indexOf('Email');
  const iStart = hdr.indexOf('Start Date');
  const roster = new Map();
  for (let r=1;r<vals.length;r++){
    const email = String(vals[r][iEmail]||'').trim().toLowerCase();
    const teamRaw = String(vals[r][iTeam]||'').trim();
    const name = String(vals[r][iName]||'').trim();
    const sd = vals[r][iStart] instanceof Date ? vals[r][iStart] : null;
    if (!email) continue;
    const teamUpper = teamRaw ? teamRaw.toUpperCase() : null;
    const allowed = teamUpper ? Array.from(TEAMS_ALLOWED).some(t => t.toUpperCase() === teamUpper) : true;
    if (!allowed) continue;
    roster.set(email, {name,team:teamRaw,startDate:sd});
  }
  return roster;
}

function _buildEntryRows_(records, roster){
  const out = [];
  const outRosterEmails = new Set();
  let preStartCount = 0;
  for (const r of records) {
    const info = roster.get(r.email);
    if (!info) {
      outRosterEmails.add(r.email);
      continue;
    }
    if (info.startDate && r.date < info.startDate) {
      preStartCount++;
      continue;
    }
    const timeStr = _minutesToTimeString_(r.minutes);
    out.push([info.name, '', info.team, r.date, timeStr, r.email, info.startDate||'', '']);
  }
  if (outRosterEmails.size > 0) {
    Logger.log('OUT_ROSTER (' + outRosterEmails.size + ' emails descartados por no estar en roster): ' +
      Array.from(outRosterEmails).sort().join(', '));
  }
  if (preStartCount > 0) {
    Logger.log('PRE_START: ' + preStartCount + ' registros descartados por fecha anterior a start date');
  }
  out.sort((a,b)=>a[3]-b[3] || a[0].localeCompare(b[0]));
  return out;
}

function _minutesToTimeString_(m){
  const h = Math.floor(m/60), mm = Math.floor(m%60);
  const s = Math.floor((m*60)%60);
  const ap = h>=12?'PM':'AM';
  const hh = (h%12)||12;
  return `${hh}:${mm.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')} ${ap}`;
}

// ---------------------------------------------------------------------------
// Firestore REST API helpers
// ---------------------------------------------------------------------------

function _personKeyFS_(name, email){
  const e = String(email || '').trim().toLowerCase();
  if (e) return 'e:' + e;
  const n = String(name || '').trim().toLowerCase();
  return 'n:' + n;
}

function _dateISO_(d){
  if (d instanceof Date && !isNaN(d.getTime())){
    return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  }
  return String(d || '');
}

function _fsVal_(v){
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { doubleValue: v };
  return { stringValue: String(v) };
}

function _fsDocPath_(collection, docId){
  return 'projects/' + FIRESTORE_PROJECT_ID + '/databases/(default)/documents/' + collection + '/' + docId;
}

/**
 * Writes entry documents to Firestore via REST API (batch commit).
 * Runs in parallel with the existing Sheet write so PDFs keep working.
 *
 * @param {Array} earliest  - output of _groupEarliestByPersonDay_ ({ email, date, minutes })
 * @param {Map}   roster    - email → { name, team, startDate }
 * @returns {{ written: number, errors: number }}
 */
function _upsertEntriesToFirestore_(earliest, roster){
  if (!FIRESTORE_PROJECT_ID) return { written: 0, errors: 0, skipped: 'NO_PROJECT_ID' };

  const token = ScriptApp.getOAuthToken();
  const baseUrl = 'https://firestore.googleapis.com/v1/projects/' + FIRESTORE_PROJECT_ID + '/databases/(default)/documents:commit';
  const headers = { Authorization: 'Bearer ' + token };

  const writes = [];
  for (const r of earliest){
    const info = roster.get(r.email);
    if (!info) continue;
    const dateISO = _dateISO_(r.date);
    if (!dateISO) continue;
    if (info.startDate && r.date < info.startDate) continue;

    const teamUp = String(info.team || '').trim().toUpperCase();
    if (!teamUp || !TEAMS_ALLOWED.has(teamUp)) continue;

    const pKey = _personKeyFS_(info.name, r.email);
    const docId = teamUp + '||' + pKey + '||' + dateISO;
    const startISO = info.startDate ? _dateISO_(info.startDate) : null;

    writes.push({
      update: {
        name: _fsDocPath_('entries', docId),
        fields: {
          name:      _fsVal_(info.name),
          email:     _fsVal_(r.email),
          team:      _fsVal_(info.team),
          dateISO:   _fsVal_(dateISO),
          minutes:   _fsVal_(r.minutes),
          startDate: _fsVal_(startISO),
          dayStatus: _fsVal_('')
        }
      }
    });
  }

  let written = 0, errors = 0;
  for (let i = 0; i < writes.length; i += FIRESTORE_BATCH_SIZE){
    const chunk = writes.slice(i, i + FIRESTORE_BATCH_SIZE);
    try {
      const res = UrlFetchApp.fetch(baseUrl, {
        method: 'post',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify({ writes: chunk }),
        muteHttpExceptions: true
      });
      const code = res.getResponseCode();
      if (code >= 200 && code < 300){
        written += chunk.length;
      } else {
        Logger.log('Firestore batch error (HTTP ' + code + '): ' + res.getContentText().slice(0, 500));
        errors += chunk.length;
      }
    } catch(e){
      Logger.log('Firestore batch exception: ' + e);
      errors += chunk.length;
    }
  }
  return { written, errors };
}

// ---------------------------------------------------------------------------
// Escritura Entries
// ---------------------------------------------------------------------------
function _ensureEntriesHeaderAndFormats_(ssid){
  const targetId = ssid || PropertiesService.getScriptProperties().getProperty(PROP.TARGET_SSID);
  if (!targetId) throw new Error('Falta TARGET_SSID para asegurar Entries.');
  const ss = SpreadsheetApp.openById(targetId);
  let sh = ss.getSheetByName(SH_ENTRIES);
  if (!sh) sh = ss.insertSheet(SH_ENTRIES);
  if (sh.getLastRow()<1) sh.getRange(1,1,1,8).setValues([['Name','IMER','Team','Date','Earliest Swipe Time','Email','Start Date','Day Status']]);
  sh.getRange('D:D').setNumberFormat('M/d/yyyy');
  sh.getRange('E:E').setNumberFormat('h:mm:ss AM/PM');
  sh.getRange('G:G').setNumberFormat('yyyy-MM-dd');
}

function _upsertEntries_(ssid, rows){
  const ss = SpreadsheetApp.openById(ssid);
  const sh = ss.getSheetByName(SH_ENTRIES);
  const hdr = sh.getRange(1,1,1,8).getValues()[0];
  const iEmail=hdr.indexOf('Email'), iDate=hdr.indexOf('Date');
  const existing = new Map();
  const vals = sh.getRange(2,1,Math.max(0,sh.getLastRow()-1),8).getValues();
  for (let r=0;r<vals.length;r++){
    const email = (vals[r][iEmail]||'').toString().toLowerCase();
    const date = vals[r][iDate];
    const dateObj = (date instanceof Date) ? date : _toDateFromExcelCell_(date);
    const dateISO = dateObj ? Utilities.formatDate(dateObj, TZ, 'yyyy-MM-dd') : '';
    if (email && dateISO)
      existing.set(email+'||'+dateISO, r+2);
  }

  const toAdd=[];
  const toAddMeta=[];
  const touches=[];
  let updated=0;
  for (const row of rows){
    const email = String(row[5]||'').trim().toLowerCase();
    const dateObj = (row[3] instanceof Date) ? row[3] : _toDateFromExcelCell_(row[3]);
    const dateISO = dateObj ? Utilities.formatDate(dateObj, TZ, 'yyyy-MM-dd') : '';
    const key = email + '||' + dateISO;
    const hit=existing.get(key);
    const team = String(row[2]||'').trim();
    const minutes = _toMinutesFromExcelCell_(row[4]);
    if (hit){
      sh.getRange(hit,1,1,row.length).setValues([row]);
      updated++;
      touches.push({ kind:'update', rowIndex:hit, email, dateISO, team, minutes });
    } else {
      toAdd.push(row);
      toAddMeta.push({ kind:'add', email, dateISO, team, minutes });
    }
  }
  let added=0;
  if (toAdd.length){
    const base = sh.getLastRow();
    sh.insertRowsAfter(base, toAdd.length);
    sh.getRange(base+1,1,toAdd.length,8).setValues(toAdd);
    added = toAdd.length;
    for (let i=0;i<toAddMeta.length;i++){
      const m = toAddMeta[i];
      touches.push({ kind:'add', rowIndex: base+1+i, email:m.email, dateISO:m.dateISO, team:m.team, minutes:m.minutes });
    }
  }
  _ensureEntriesHeaderAndFormats_(ssid);
  return { updated, added, touches };
}

// ---------------------------------------------------------------------------
// Archivos procesados
// ---------------------------------------------------------------------------
function _getUnprocessedFiles_(folderId){
  const folder=DriveApp.getFolderById(folderId);
  const it=folder.getFiles();
  const done=_getProcessedSet_();
  const out=[];
  while(it.hasNext()){
    const f=it.next();
    if (done.has(f.getId())) continue;
    if (!/\.xlsx?$/i.test(f.getName())) continue;
    out.push(f);
  }
  out.sort((a,b)=>a.getDateCreated()-b.getDateCreated());
  return out;
}

function _getProcessedSet_(){
  const raw=PropertiesService.getScriptProperties().getProperty(PROP.PROCESSED);
  if(!raw)return new Set();
  try{return new Set(JSON.parse(raw));}catch(e){return new Set();}
}

function _markProcessed_(files){
  const set=_getProcessedSet_();
  for(const f of files)set.add(f.getId());
  PropertiesService.getScriptProperties().setProperty(PROP.PROCESSED,JSON.stringify([...set]));
}
