function createSafeFileName_(base){
  const maxLen = 120;
  const clean = String(base || 'reporte')
    .normalize('NFD').replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s._-]+/g, '-');
  const safe = clean || 'reporte';
  const truncated = safe.length > maxLen ? safe.slice(0, maxLen) : safe;
  return truncated.replace(/-+/g, '-');
}

function sanitizeReportPayload_(payload){
  const safeBool = (val) => Boolean(val);
  const safeNumber = (val) => {
    const num = (typeof val === 'number') ? val : Number(val);
    return Number.isFinite(num) ? num : 0;
  };
  const safePercent = (val) => {
    const num = (typeof val === 'number') ? val : Number(val);
    return Number.isFinite(num) ? Math.round(num * 10) / 10 : null;
  };
  const safeString = (val, fallback) => {
    if (val == null) return fallback || '';
    const str = String(val);
    return str.trim() || (fallback || '');
  };

  if (!payload || typeof payload !== 'object'){
    return {
      person: { name: '', email: '', team: '' },
      metricsAll: {
        expected: 0, present: 0, ontime: 0, late: 0, absent: 0, justifiedLate:0,
        attendance_pct: null, compliance_pct: null, total_pct: null,
        sinceISO: '', toISO: ''
      },
      metricsMonths: [],
      rows: [],
      quarter: null,
      aggregate: null,
      people: []
    };
  }

  const person = payload.person || {};
  const metricsAll = payload.metricsAll || {};
  const metricsMonths = Array.isArray(payload.metricsMonths) ? payload.metricsMonths : [];
  const people = Array.isArray(payload.people) ? payload.people : [];
  const quarterRaw = payload.quarter || {};

  const sanitizeMetrics = (metrics) => ({
    expected: safeNumber(metrics.expected),
    present: safeNumber(metrics.present),
    ontime: safeNumber(metrics.ontime),
    late: safeNumber(metrics.late),
    absent: safeNumber(metrics.absent),
    justifiedLate: safeNumber(metrics.justifiedLate),
    attendance_pct: safePercent(metrics.attendance_pct),
    compliance_pct: safePercent(metrics.compliance_pct),
    total_pct: safePercent(metrics.total_pct),
    sinceISO: safeString(metrics.sinceISO, ''),
    toISO: safeString(metrics.toISO, ''),
    month: safeString(metrics.month, ''),
    label: safeString(metrics.label, ''),
    name: safeString(metrics.name, ''),
    startISO: safeString(metrics.startISO, ''),
    endISO: safeString(metrics.endISO, ''),
    team: safeString(metrics.team, '')
  });

  const quarterSafe = {
    label: safeString(quarterRaw.label, ''),
    name: safeString(quarterRaw.name, ''),
    startISO: safeString(quarterRaw.startISO || quarterRaw.start || payload.quarterStartISO, ''),
    endISO: safeString(quarterRaw.endISO || quarterRaw.end || payload.quarterEndISO, ''),
    year: safeString(quarterRaw.year, ''),
    sequence: safeString(quarterRaw.sequence, ''),
    code: safeString(quarterRaw.code, '')
  };

  return {
    person: {
      name: safeString(person.name, '—'),
      email: safeString(person.email, '—'),
      team: safeString(person.team, '—'),
      title: safeString(person.title, '')
    },
    metricsAll: sanitizeMetrics(metricsAll),
    metricsMonths: metricsMonths.map(m => sanitizeMetrics(m)),
    rows: Array.isArray(payload.rows) ? payload.rows.map(r => ({
      date: safeString(r.date, ''),
      status: safeString(r.status, ''),
      arrival: safeString(r.arrival, ''),
      flag: safeString(r.flag, ''),
      name: safeString(r.name, ''),
      email: safeString(r.email, ''),
      note: safeString(r.note, ''),
      isLate: safeBool(r.isLate),
      isAbsent: safeBool(r.isAbsent),
      location: safeString(r.location, ''),
      justification: safeString(r.justification, '')
    })) : [],
    quarter: quarterSafe,
    aggregate: payload.aggregate ? sanitizeMetrics(payload.aggregate) : null,
    previousQuarter: payload.previousQuarter ? sanitizeMetrics(payload.previousQuarter) : null,
    people: people.map(p => ({
      name: safeString(p.name, '—'),
      email: safeString(p.email, '—'),
      expected: safeNumber(p.expected),
      present: safeNumber(p.present),
      ontime: safeNumber(p.ontime),
      late: safeNumber(p.late),
      absent: safeNumber(p.absent),
      justifiedLate: safeNumber(p.justifiedLate),
      attendance_pct: safePercent(p.attendance_pct),
      compliance_pct: safePercent(p.compliance_pct),
      total_pct: safePercent(p.total_pct),
      team: safeString(p.team, ''),
      role: safeString(p.role, ''),
      grade: safeString(p.grade, '')
    })),
    attachments: Array.isArray(payload.attachments) ? payload.attachments.map(a => ({
      name: safeString(a.name, ''),
      url: safeString(a.url, ''),
      note: safeString(a.note, ''),
      type: safeString(a.type, ''),
      uploadedAt: safeString(a.uploadedAt, '')
    })) : [],
    notes: safeString(payload.notes, ''),
    generatedAt: safeString(payload.generatedAt, ''),
    monthKey: safeString(payload.monthKey, ''),
    quarterStartISO: safeString(payload.quarterStartISO, ''),
    quarterEndISO: safeString(payload.quarterEndISO, ''),
    team: safeString(payload.team, safeString(person.team, '')),
    extra: payload.extra && typeof payload.extra === 'object' ? payload.extra : {}
  };
}

function formatIsoDateFriendly_(iso){
  if (!iso) return '—';
  try {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return iso;
    return Utilities.formatDate(date, TZ, 'yyyy-MM-dd HH:mm');
  } catch(err){
    return iso;
  }
}

function pdfBooleanLabel_(value){
  return value ? 'Yes' : 'No';
}

function chartToBase64_(chart){
  if (!chart) return '';
  try {
    let blob = null;
    try {
      if (chart.getAs.length >= 2) {
        blob = chart.getAs('image/png', {resolution:300});
      } else {
        blob = chart.getAs('image/png');
      }
    } catch(inner){
      try { blob = chart.getAs('image/png'); } catch(ignore) {}
    }
    if (!blob) return '';
    return Utilities.base64Encode(blob.getBytes());
  } catch(err){
    Logger.log('chartToBase64_ error: ' + err);
    return '';
  }
}

function getPdfLogoBase64_(){
  if (PDF_LOGO_BASE64_OVERRIDE) return PDF_LOGO_BASE64_OVERRIDE;
  if (__PDF_LOGO_CACHE) return __PDF_LOGO_CACHE;
  try {
    const response = UrlFetchApp.fetch(PDF_LOGO_URL, { muteHttpExceptions: true });
    if (response.getResponseCode() >= 200 && response.getResponseCode() < 300){
      const bytes = response.getContent();
      __PDF_LOGO_CACHE = Utilities.base64Encode(bytes);
      return __PDF_LOGO_CACHE;
    }
  } catch(err){
    Logger.log('getPdfLogoBase64_ error: ' + err);
  }
  __PDF_LOGO_CACHE = '';
  return __PDF_LOGO_CACHE;
}

function formatDateLabelForPdf_(iso){
  if (!iso) return '—';
  const parsed = safeFromISO_(iso);
  if (!parsed) return iso;
  try {
    return Utilities.formatDate(parsed, TZ, 'dd MMM yyyy');
  } catch(err){
    return iso;
  }
}

function statusDescriptorForPdf_(status){
  const MAP = {
    OnTime: { label:'On time', tone:'positive' },
    Late: { label:'Late', tone:'warning' },
    LateJustified: { label:'Late (justified)', tone:'warning' },
    Absent: { label:'Absent', tone:'negative' },
    ExcludedBad: { label:'Excluded (data)', tone:'muted' },
    ExcludedJustified: { label:'Excluded (justified)', tone:'muted' },
    Special: { label:'Special', tone:'info' },
    Excused: { label:'Excused', tone:'muted' }
  };
  return MAP[status] || { label: status || '—', tone:'muted' };
}

function computeTrendLabel_(list){
  if (!Array.isArray(list) || list.length < 3) return '';
  const lastThree = list.slice(-3);
  if (lastThree.every(v => typeof v === 'number')){
    const [a,b,c] = lastThree;
    if (c >= b && b >= a) return 'Trend: attendance improving';
    if (c <= b && b <= a) return 'Trend: attendance declining';
  }
  return '';
}

function buildMonthlyPdfView_(payload, monthKey, options){
  const metricsAll = payload.metricsAll || {};
  const person = payload.person || {};
  const teamLabel = payload.team || person.team || '—';
  const coverage = (metricsAll.sinceISO && metricsAll.toISO)
    ? `${metricsAll.sinceISO} → ${metricsAll.toISO}`
    : '—';
  const monthLabel = monthKey ? (monthNameEnglish_(monthKey) || monthKey)
    : (metricsAll.label || monthNameEnglish_(metricsAll.month) || 'Full history');
  const generatedAtIso = payload.generatedAt || new Date().toISOString();
  const generatedAtLabel = formatIsoDateFriendly_(generatedAtIso);
  const goalMet = typeof metricsAll.attendance_pct === 'number' && metricsAll.attendance_pct >= ATTENDANCE_GOAL_PCT;

  const summaryItems = [
    { label:'Expected', value: formatIntegerLabel_(metricsAll.expected) },
    { label:'Present', value: formatIntegerLabel_(metricsAll.present) },
    { label:'On time', value: formatIntegerLabel_(metricsAll.ontime) },
    { label:'Late', value: formatIntegerLabel_(metricsAll.late) },
    { label:'Absent', value: formatIntegerLabel_(metricsAll.absent) },
    { label:'Justified late', value: formatIntegerLabel_(metricsAll.justifiedLate) }
  ];

  const percentItems = [
    { label:'Attendance %', value: formatPercentLabel_(metricsAll.attendance_pct) },
    { label:'Compliance %', value: formatPercentLabel_(metricsAll.compliance_pct) },
    { label:'Total score', value: formatPercentLabel_(metricsAll.total_pct) }
  ];

  const months = (payload.metricsMonths || []).map(m => {
    const label = monthNameEnglish_(m.month) || m.label || m.month || '—';
    return {
      label,
      expected: formatIntegerLabel_(m.expected),
      present: formatIntegerLabel_(m.present),
      ontime: formatIntegerLabel_(m.ontime),
      late: formatIntegerLabel_(m.late),
      absent: formatIntegerLabel_(m.absent),
      attendance: formatPercentLabel_(m.attendance_pct),
      compliance: formatPercentLabel_(m.compliance_pct),
      total: formatPercentLabel_(m.total_pct),
      isTarget: !!(monthKey && m.month === monthKey)
    };
  });

  let bestHighlight = '';
  let worstHighlight = '';
  if (months.length){
    const sorted = months.slice().sort((a,b)=>{
      const av = (payload.metricsMonths || []).find(mm=> (monthNameEnglish_(mm.month) || mm.month || '—') === a.label) || {};
      const bv = (payload.metricsMonths || []).find(mm=> (monthNameEnglish_(mm.month) || mm.month || '—') === b.label) || {};
      return (bv.attendance_pct || 0) - (av.attendance_pct || 0);
    });
    const sourceMonths = payload.metricsMonths || [];
    if (sorted[0]){
      const top = sourceMonths.find(m => (monthNameEnglish_(m.month) || m.label || m.month || '—') === sorted[0].label) || sourceMonths[0];
      if (top) bestHighlight = `Best month: ${(monthNameEnglish_(top.month) || top.month || sorted[0].label)} (${formatPercentLabel_(top.attendance_pct)})`;
    }
    if (sorted.length > 1){
      const bottomBase = sorted[sorted.length-1];
      const bottom = sourceMonths.find(m => (monthNameEnglish_(m.month) || m.label || m.month || '—') === bottomBase.label) || sourceMonths[sourceMonths.length-1];
      if (bottom) worstHighlight = `Lowest attendance month: ${(monthNameEnglish_(bottom.month) || bottom.month || bottomBase.label)} (${formatPercentLabel_(bottom.attendance_pct)})`;
    }
  }
  const trendHighlight = computeTrendLabel_((payload.metricsMonths || []).map(m=> typeof m.attendance_pct === 'number' ? m.attendance_pct : null));
  const highlights = [bestHighlight, worstHighlight, trendHighlight].filter(Boolean);

  const timelineAll = Array.isArray(payload.rows) ? payload.rows.slice() : [];
  timelineAll.sort((a,b)=>{
    const ad = a && a.date ? String(a.date) : '';
    const bd = b && b.date ? String(b.date) : '';
    if (ad === bd) return 0;
    return ad < bd ? 1 : -1;
  });
  const timelineLimited = timelineAll.slice(0, PDF_ATTENDANCE_MAX_ROWS).map((row, idx) => {
    const descriptor = statusDescriptorForPdf_(row.status);
    const flag = String(row.flag || '').toLowerCase();
    let flagLabel = '';
    if (flag === 'justified' || flag === 'justificado'){ flagLabel = 'Justificado'; }
    else if (flag === 'bad'){ flagLabel = 'Datos erróneos'; }
    const note = row.justification || row.note || '';
    return {
      index: idx + 1,
      dateLabel: formatDateLabelForPdf_(row.date),
      statusLabel: descriptor.label,
      tone: descriptor.tone,
      arrival: row.arrival || '—',
      flagLabel,
      note,
      rawStatus: row.status || ''
    };
  });

  const attachments = (payload.attachments || []).map(att => ({
    name: att.name || 'Attachment',
    note: att.note || '',
    url: att.url || '',
    type: att.type || '',
    uploadedAt: att.uploadedAt ? formatIsoDateFriendly_(att.uploadedAt) : ''
  }));

  const charts = {};
  if (Array.isArray(payload.metricsMonths) && payload.metricsMonths.length >= 2){
    try {
      const data = Charts.newDataTable();
      data.addColumn(Charts.ColumnType.STRING, 'Month');
      data.addColumn(Charts.ColumnType.NUMBER, 'Attendance %');
      data.addColumn(Charts.ColumnType.NUMBER, 'Compliance %');
      (payload.metricsMonths || []).forEach(m => {
        const label = monthNameEnglish_(m.month || '') || (m.month || '—');
        const att = typeof m.attendance_pct === 'number' ? m.attendance_pct / 100 : null;
        const comp = typeof m.compliance_pct === 'number' ? m.compliance_pct / 100 : null;
        data.addRow([label, att, comp]);
      });
      const chart = Charts.newLineChart()
        .setDataTable(data)
        .setDimensions(620, 320)
        .setCurveStyle(Charts.CurveStyle.SMOOTH)
        .setPointStyle(Charts.PointStyle.MEDIUM)
        .setTitle('Attendance vs compliance trend')
        .setLegendPosition(Charts.Position.RIGHT)
        .setColors(['#1a73e8','#ea4335'])
        .setOption('vAxis', { format: '0%', viewWindow:{ min:0, max:1 } })
        .build();
      charts.trend = chartToBase64_(chart);
    } catch(err){ Logger.log('Trend chart error: ' + err); }
  }

  if (metricsAll && (metricsAll.present || metricsAll.late || metricsAll.absent || metricsAll.justifiedLate)){
    try {
      const data = Charts.newDataTable();
      data.addColumn(Charts.ColumnType.STRING, 'Category');
      data.addColumn(Charts.ColumnType.NUMBER, 'Days');
      data.addRow(['On time', Number(metricsAll.ontime) || 0]);
      data.addRow(['Late', Number(metricsAll.late) || 0]);
      data.addRow(['Absent', Number(metricsAll.absent) || 0]);
      if (Number(metricsAll.justifiedLate) > 0) data.addRow(['Justified', Number(metricsAll.justifiedLate) || 0]);
      const chart = Charts.newPieChart()
        .setDataTable(data)
        .setDimensions(360, 320)
        .setTitle('Event distribution')
        .setOption('pieHole', 0.35)
        .setColors(['#34a853','#f9ab00','#d93025','#5f6368'])
        .build();
      charts.breakdown = chartToBase64_(chart);
    } catch(err){ Logger.log('Breakdown chart error: ' + err); }
  }

  return {
    title: `Attendance report · ${person.name || person.email || '—'}`,
    generatedAtLabel,
    periodLabel: monthLabel,
    coverage,
    teamLabel,
    person: {
      name: person.name || '—',
      email: person.email || '—',
      team: teamLabel,
      title: person.title || ''
    },
    goalMet,
    summaryItems,
    percentItems,
    highlights,
    months,
    timeline: {
      rows: timelineLimited,
      hasMore: timelineAll.length > timelineLimited.length,
      totalCount: timelineAll.length
    },
    attachments,
    charts,
    notes: payload.notes || '',
    extra: payload.extra || {},
    logoBase64: getPdfLogoBase64_(),
    credit: 'PDF engine powered by Zab'
  };
}

function buildQuarterPdfView_(payload, teamLabel, options){
  const aggregate = payload.aggregate || {};
  const quarter = payload.quarter || {};
  const previous = payload.previousQuarter || null;
  const coverage = (payload.quarterStartISO && payload.quarterEndISO)
    ? `${payload.quarterStartISO} → ${payload.quarterEndISO}`
    : ((quarter.startISO && quarter.endISO) ? `${quarter.startISO} → ${quarter.endISO}` : '—');
  const labelQuarter = quarter.label || quarter.name || 'Quarter';
  const generatedAtIso = payload.generatedAt || new Date().toISOString();
  const generatedAtLabel = formatIsoDateFriendly_(generatedAtIso);
  const goalMet = typeof aggregate.attendance_pct === 'number' && aggregate.attendance_pct >= ATTENDANCE_GOAL_PCT;

  const summaryItems = [
    { label:'Expected', value: formatIntegerLabel_(aggregate.expected) },
    { label:'Present', value: formatIntegerLabel_(aggregate.present) },
    { label:'On time', value: formatIntegerLabel_(aggregate.ontime) },
    { label:'Late', value: formatIntegerLabel_(aggregate.late) },
    { label:'Absent', value: formatIntegerLabel_(aggregate.absent) },
    { label:'Justified (late)', value: formatIntegerLabel_(aggregate.justifiedLate) }
  ];

  const percentItems = [
    { label:'Attendance %', value: formatPercentLabel_(aggregate.attendance_pct) },
    { label:'Compliance %', value: formatPercentLabel_(aggregate.compliance_pct) },
    { label:'Total score', value: formatPercentLabel_(aggregate.total_pct) }
  ];

  let comparisonText = 'No previous data available for comparison.';
  if (previous){
    const diff = (typeof aggregate.attendance_pct === 'number' ? aggregate.attendance_pct : 0) - (typeof previous.attendance_pct === 'number' ? previous.attendance_pct : 0);
    const sign = diff >= 0 ? '+' : '';
    comparisonText = `Comparativa vs ${previous.label || previous.name || 'periodo anterior'}: ${sign}${diff.toFixed(1)} puntos en asistencia.`;
  }

  const peopleSource = Array.isArray(payload.people) ? payload.people.slice() : [];
  peopleSource.sort((a,b)=> (b.total_pct || 0) - (a.total_pct || 0));
  const peopleLimited = peopleSource.slice(0, PDF_QUARTER_MAX_PEOPLE).map((person, idx) => ({
    index: idx + 1,
    name: person.name || '—',
    email: person.email || '—',
    expected: formatIntegerLabel_(person.expected),
    present: formatIntegerLabel_(person.present),
    ontime: formatIntegerLabel_(person.ontime),
    late: formatIntegerLabel_(person.late),
    absent: formatIntegerLabel_(person.absent),
    attendance: formatPercentLabel_(person.attendance_pct),
    compliance: formatPercentLabel_(person.compliance_pct),
    total: formatPercentLabel_(person.total_pct)
  }));

  const topPerformers = peopleSource.slice(0, 3).map(p => ({
    name: p.name || '—',
    email: p.email || '—',
    total: formatPercentLabel_(p.total_pct)
  }));
  const bottomPerformers = peopleSource.slice(-3).reverse().map(p => ({
    name: p.name || '—',
    email: p.email || '—',
    total: formatPercentLabel_(p.total_pct)
  }));

  const charts = {};
  if (peopleSource.length){
    try {
      const data = Charts.newDataTable();
      data.addColumn(Charts.ColumnType.STRING, 'Persona');
      data.addColumn(Charts.ColumnType.NUMBER, 'Score');
      peopleSource.slice(0, 12).forEach(p => data.addRow([p.name || '—', typeof p.total_pct === 'number' ? p.total_pct / 100 : null]));
      const chart = Charts.newColumnChart()
        .setDataTable(data)
        .setDimensions(640, 320)
        .setTitle('Top 12 puntajes totales')
        .setLegendPosition(Charts.Position.NONE)
        .setColors(['#1a73e8'])
        .setOption('vAxis', { format:'0%', viewWindow:{ min:0, max:1 } })
        .setOption('hAxis', { slantedText:true })
        .build();
      charts.topScores = chartToBase64_(chart);
    } catch(err){ Logger.log('Quarter chart topScores error: ' + err); }
  }

  if (Array.isArray(payload.metricsMonths) && payload.metricsMonths.length){
    try {
      const data = Charts.newDataTable();
      data.addColumn(Charts.ColumnType.STRING, 'Mes');
      data.addColumn(Charts.ColumnType.NUMBER, 'Asistencia %');
      (payload.metricsMonths || []).forEach(m => {
        const label = monthNameEnglish_(m.month || '') || (m.month || '—');
        const att = typeof m.attendance_pct === 'number' ? m.attendance_pct / 100 : null;
        data.addRow([label, att]);
      });
      if (data.getNumberOfRows() > 0){
        const chart = Charts.newLineChart()
          .setDataTable(data)
          .setDimensions(640, 320)
          .setTitle('Histórico asistencia por mes')
          .setLegendPosition(Charts.Position.NONE)
          .setColors(['#34a853'])
          .setOption('vAxis', { format:'0%', viewWindow:{ min:0, max:1 } })
          .build();
        charts.monthHistory = chartToBase64_(chart);
      }
    } catch(err){ Logger.log('Quarter chart monthHistory error: ' + err); }
  }

  return {
    title: `Quarterly Attendance Report · ${teamLabel}`,
    generatedAtLabel,
    quarterLabel: labelQuarter,
    coverage,
    teamLabel,
    goalMet,
    summaryItems,
    percentItems,
    comparisonText,
    people: {
      rows: peopleLimited,
      hasMore: peopleSource.length > peopleLimited.length,
      totalCount: peopleSource.length
    },
    topPerformers,
    bottomPerformers,
    charts,
    notes: payload.notes || '',
    attachments: (payload.attachments || []).map(att => ({
      name: att.name || 'Archivo',
      note: att.note || '',
      url: att.url || ''
    })),
    extra: payload.extra || {},
    logoBase64: getPdfLogoBase64_(),
    credit: 'PDF engine powered by Zab'
  };
}

function renderMonthlyPdfHtml_(payload, monthKey, options){
  const opts = options || {};
  let template;
  try {
    template = HtmlService.createTemplateFromFile(PDF_TEMPLATE_MONTHLY);
  } catch(err){
    throw new Error('No se encontró la plantilla HTML mensual: ' + PDF_TEMPLATE_MONTHLY);
  }
  const view = buildMonthlyPdfView_(payload, monthKey, opts);
  template.view = view;
  template.helpers = { booleanLabel: pdfBooleanLabel_ };
  let htmlOutput;
  try {
    htmlOutput = template.evaluate();
  } catch(renderErr){
    throw new Error('Error al evaluar la plantilla mensual: ' + renderErr);
  }
  htmlOutput.setTitle(view.title);
  const html = htmlOutput.getContent();
  const fileBase = opts.baseFileName || createSafeFileName_(view.title);
  const blob = Utilities.newBlob(html, 'text/html', fileBase + '.html').getAs('application/pdf');
  return blob;
}

function renderQuarterPdfHtml_(teamLabel, payload, options){
  const opts = options || {};
  let template;
  try {
    template = HtmlService.createTemplateFromFile(PDF_TEMPLATE_QUARTER);
  } catch(err){
    throw new Error('No se encontró la plantilla HTML trimestral: ' + PDF_TEMPLATE_QUARTER);
  }
  const view = buildQuarterPdfView_(payload, teamLabel, opts);
  template.view = view;
  template.helpers = { booleanLabel: pdfBooleanLabel_ };
  let htmlOutput;
  try {
    htmlOutput = template.evaluate();
  } catch(renderErr){
    throw new Error('Error al evaluar la plantilla trimestral: ' + renderErr);
  }
  htmlOutput.setTitle(view.title);
  const html = htmlOutput.getContent();
  const fileBase = opts.baseFileName || createSafeFileName_(view.title);
  const blob = Utilities.newBlob(html, 'text/html', fileBase + '.html').getAs('application/pdf');
  return blob;
}

function storeQuarterPdf_(blob){
  const folder = (function(){
    const props = PropertiesService.getScriptProperties();
    const key = PROP_REPORT_FOLDER_QUARTER;
    const existing = props.getProperty(key);
    if (existing){
      try { return DriveApp.getFolderById(existing); } catch(err){}
    }
    const parent = DriveApp.getRootFolder();
    const newFolder = parent.createFolder(REPORT_FOLDER_NAME_QUARTER);
    props.setProperty(key, newFolder.getId());
    return newFolder;
  })();
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const id = file.getId();
  const viewUrl = file.getUrl();
  const previewUrl = 'https://drive.google.com/file/d/' + id + '/preview';
  const downloadUrl = 'https://drive.google.com/uc?export=download&id=' + id;
  return { fileId:id, viewUrl, previewUrl, downloadUrl };
}

function renderQuarterReport_(teamLabel, quarterData){
  const sanitized = sanitizeReportPayload_(Object.assign({}, quarterData, { team: teamLabel }));
  const labelTeam = sanitized.team || teamLabel || 'equipo';
  const labelQuarter = (sanitized.quarter && sanitized.quarter.label) || (sanitized.quarter && sanitized.quarter.name) || 'quarter';
  const filenameSeed = `${labelTeam}-${labelQuarter}-${sanitized.quarterStartISO || ''}-${sanitized.quarterEndISO || ''}`;
  const baseFileName = createSafeFileName_(filenameSeed);
  const pdf = renderQuarterPdfHtml_(labelTeam, sanitized, { baseFileName });
  if (pdf && typeof pdf.setName === 'function'){
    pdf.setName(baseFileName + '.pdf');
  }
  return pdf;
}

function generateQuarterReport_(team, quarterStartISO){
  const summary = getTeamQuarterSummary(team, quarterStartISO);
  if (!summary || !summary.quarter){
    throw new Error('No se encontró info para el quarter');
  }
  const blob = renderQuarterReport_(summary.team, summary);
  const info = storeQuarterPdf_(blob);
  return {
    team: summary.team,
    quarter: summary.quarter,
    generatedAt: new Date().toISOString(),
    fileName: blob.getName(),
    fileId: info.fileId,
    viewUrl: info.viewUrl,
    previewUrl: info.previewUrl,
    downloadUrl: info.downloadUrl
  };
}

function generateQuarterReportAPI(team, quarterStartISO){
  const normTeam = normalizeTeam_(team);
  if (!normTeam) throw new Error('Equipo inválido');
  const quarter = String(quarterStartISO || '').trim();
  if (!quarter) throw new Error('quarterStartISO requerido');
  return generateQuarterReport_(normTeam, quarter);
}
/**  -----------------------------  Asistencia — hiper-optimizada  -----------------------------
 * Optimizaciones sin romper compatibilidad:
 * - _lastUpdatedToken_ memoizado por ejecución y reseteado en _verBump_.
 * - getLatestWeekWithDataAPI(): devuelve una única semana inicial con datos reales (hasData).
 * - getInitialPayload(): primer paint en una sola llamada.
 * ------------------------------------------------------------------------------------------- */

// //////////////////// Config ////////////////////
const PROP_SSID        = 'ASISTENCIA_SPREADSHEET_ID';
const PROP_VER         = 'ASIS_VER';
const TZ               = 'America/Mexico_City';
const TEAMS_ALLOWED    = ['Sales','HVO','CA'];
const FLAG_JUSTIFIERS  = new Set([
  'manager.one@yourcompany.com',
  'manager.two@yourcompany.com',
  'manager.three@yourcompany.com',
  'manager.four@yourcompany.com',
  'manager.five@yourcompany.com',
  'manager.six@yourcompany.com',
  'manager.seven@yourcompany.com',
  'admin@yourcompany.com',
  'manager.eight@yourcompany.com'
].map(email => String(email || '').trim().toLowerCase()));
const ANCHOR_START_ISO = '2025-02-01';
const SCHEDULE_HHMM    = '08:00';
const GRACE_MINUTES    = 1;
const PROP_REPORT_TEMPLATE = 'REPORT_TEMPLATE_ID';
const PROP_REPORT_TEMPLATE_Q = 'REPORT_TEMPLATE_Q_ID';
const DEFAULT_REPORT_TEMPLATE_ID = '1ondQyjz2tMM57qoKwy0SjVWmGSvq_Vhr3dVd4HTyFlY';
const DEFAULT_REPORT_TEMPLATE_Q_ID = '1vhXR2cQ_N9P8SbVziLOkfinRGOIg1pXjJhI_HwpugIw';
const LOCK_WAIT_MS = 3000;
const LOCK_MAX_ATTEMPTS = 3;
const MONTH_NAMES_ES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MONTH_NAMES_EN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const REPORT_FOLDER_NAME_MONTHLY = 'Reportes Asistencia';
const REPORT_FOLDER_NAME_QUARTER = 'Reportes Trimestrales';
const PROP_REPORT_FOLDER_MONTHLY = 'REPORT_OUTPUT_FOLDER_ID';
const PROP_REPORT_FOLDER_QUARTER = 'REPORT_OUTPUT_FOLDER_Q_ID';
const ATTENDANCE_GOAL_PCT = 95;

function isAllowedJustifier_(email){
  if (!email) return false;
  return FLAG_JUSTIFIERS.has(String(email).trim().toLowerCase());
}

const PDF_TEMPLATE_MONTHLY = 'PdfMonthlyTemplate';
const PDF_TEMPLATE_QUARTER = 'PdfQuarterTemplate';
const PDF_ATTENDANCE_MAX_ROWS = 220;
const PDF_QUARTER_MAX_PEOPLE = 120;
const PDF_LOGO_URL = 'https://via.placeholder.com/200x60?text=LOGO';
const PDF_LOGO_PLACEHOLDER = (
  '/9j/4AAQSkZJRgABAQAAAQABAAD/7AARRHVja3kAAQAEAAAAPAAA/+EAGEV4aWYAAElJKgAIAAAAAAAAAAAAAAD/4QMvaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wLwA8P3hwYWNrZXQg'
  + 'YmVnaW49Iu+7vyIgaWQ9Ilc1TTBNcENlaGlIenJlU3pOVGN6a2M5ZCI/PiA8eDp4bXBtZXRhIHhtbG5zOng9ImFkb2JlOm5zOm1ldGEvIiB4OnhtcHRrPSJBZG9iZSBYTVAgQ29yZSA5LjEt'
  + 'YzAwMiA3OS43OGI3NjM4ZTYsIDIwMjUvMDIvMTEtMjM6MTQ6MTQgICAgICAgICI+IDxyZGY6UkRGIHhtbG5zOnJkZj0iaHR0cDovL3d3dy53My5vcmcvMTk5OS8wMi8yMi1yZGYtc3ludGF4'
  + 'LW5zIyI+IDxyZGY6RGVzY3JpcHRpb24gcmRmOmFib3V0PSIiIHhtbG5zOnhtcD0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wLyIgeG1sbnM6eG1wTU09Imh0dHA6Ly9ucy5hZG9iZS5j'
  + 'b20veGFwLzEuMC9tbS8iIHhtbG5zOnN0UmVmPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvc1R5cGUvUmVzb3VyY2VSZWYjIiB4bXA6Q3JlYXRvclRvb2w9IkFkb2JlIFBob3Rvc2hv'
  + 'cCAyNi41IChXaW5kb3dzKSIgeG1wTU06SW5zdGFuY2VJRD0ieG1wLmlpZDpEOTYxMzIxODI0N0MxMUYwOUQxODkyMjI5MDc1QTZENSIgeG1wTU06RG9jdW1lbnRJRD0ieG1wLmRpZDpEOTYx'
  + 'MzIxOTI0N0MxMUYwOUQxODkyMjI5MDc1QTZENSI+IDx4bXBNTTpEZXJpdmVkRnJvbSBzdFJlZjppbnN0YW5jZUlEPSJ4bXAuaWlkOkQ5NjEzMjE2MjQ3QzExRjA5RDE4OTIyMjkwNzVBNkQ1'
  + 'IiBzdFJlZjpkb2N1bWVudElEPSJ4bXAuZGlkOkQ5NjEzMjE3MjQ3QzExRjA5RDE4OTIyMjkwNzVBNkQ1Ii8+IDwvcmRmOkRlc2NyaXB0aW9uPiA8L3JkZjpSREY+IDwveDp4bXBtZXRhPiA8'
  + 'P3hwYWNrZXQgZW5kPSJyIj8+/9sAQwAEAwMEAwMEBAQEBQUEBQcLBwcGBgcOCgoICxAOEREQDhAPEhQaFhITGBMPEBYfFxgbGx0dHREWICIfHCIaHB0c/9sAQwEFBQUHBgcNBwcNHBIQEhwc'
  + 'HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc/8AAEQgCFwfQAwERAAIRAQMRAf/EAB0AAQADAAMBAQEAAAAAAAAAAAAHCAkEBQYDAgH/xABfEAABAwID'
  + 'BAQDEAwMBQMEAwEAAQIDBAUGBxEIEiExE0FRYRQicQkVFjI1OEJSVnJ0gYKRsrMXGCM3YnWEkpS00tMZJTNDVXOTlaGipdEkY4OxwTRTwkSjw+EmNnbw/8QAFQEBAQAAAAAAAAAAAAAAAAAA'
  + 'AAL/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwC/wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD5ve2Fjnvc1rGpq5y8EROtVUDoq3HOF7YulbiSzUrtdNJ66Ji69nFwHRVGd+WtMz'
  + 'ekzAwsqa6aMusD1+ZHqoHH+z9lf7vcO/pzP9wH2fsr/d7h39OZ/uB2FNnFl5WORKfHeF5XOTVGsu1OrtPJv6gegtmJrLeVRLbd7fWq5NUSmqWSKqdvBQO2AAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
);

const PDF_LOGO_BASE64_OVERRIDE = '';
let __PDF_LOGO_CACHE = '';

const SH_ENTRIES   = 'Entries';
const SH_OVERRIDES = 'Overrides';
const SH_JUST      = 'Justifications';
const SH_SCHED     = 'Schedules';
const SH_WFH       = 'WFH';
const SH_LOG       = 'JustLog';

// Caché
const CACHE_PREFIX   = 'ASIS_SCH_V3';
const CACHE_MAX_TTL  = 21600; // 6h límite
// TTLs are in SECONDS (CacheService). Keep them long enough to matter; cache keys already
// include a version token so changes invalidate naturally.
const TTL = {
  weeks: 21600,         // 6h
  roster: 21600,        // 6h
  weekData: 21600,      // 6h
  personAll: 21600,     // 6h
  quarterList: 21600,   // 6h
  quarterTeam: 21600,   // 6h
  initialPayload: 3600, // 1h
  entries: 21600        // 6h (chunked cache; may be evicted by CacheService if too large)
};

// Usage logging: writing to the same spreadsheet updates Drive "last updated" which can
// effectively bust cache keys across requests. Keep this OFF for performance unless you
// explicitly need sheet-based analytics.
const ENABLE_USAGE_LOG_SHEET = false;
// Bump para invalidar caché cuando cambia la lógica de lectura/parseo de Entries.
const ENTRY_CACHE_VERSION = 4;
const ENTRY_CACHE_DATES_PER_CHUNK = 21;
const ENTRY_CACHE_DAYSTATUS_CHUNK_SIZE = 500;
const MAX_ENTRY_ROWS = 15000;
const MAX_WEEK_WARM = 4;
let __STRUCTURE_VALIDATED = false;

function _warn_(msg){
  try {
    Logger.log('WARN: ' + msg);
  } catch(e){}
}

function _info_(msg){
  try {
    Logger.log('INFO: ' + msg);
  } catch(e){}  
}

function monthNameSpanish_(ym){
  if (!ym || typeof ym !== 'string') return ym || '';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const monthNum = Number(parts[1]);
  if (!monthNum || monthNum < 1 || monthNum > 12) return ym;
  return MONTH_NAMES_ES[monthNum - 1] + ' ' + year;
}

function monthNameEnglish_(ym){
  if (!ym || typeof ym !== 'string') return ym || '';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const monthNum = Number(parts[1]);
  if (!monthNum || monthNum < 1 || monthNum > 12) return ym;
  return MONTH_NAMES_EN[monthNum - 1] + ' ' + year;
}

function formatPercentLabel_(val){
  if (val == null || val === '') return '—';
  const num = (typeof val === 'number') ? val : Number(val);
  if (isNaN(num)) return '—';
  return num.toFixed(1) + '%';
}

function formatIntegerLabel_(val){
  const num = Number(val);
  return Number.isFinite(num) ? String(Math.round(num)) : '0';
}

function validatePlaceholders_(doc, body, required, context){
  if (!body) throw new Error('Plantilla sin cuerpo');
  const bodyText = body.getText();
  required.forEach(ph => {
    if (!bodyText || bodyText.indexOf(ph) === -1){
      const docId = (doc && typeof doc.getId === 'function') ? doc.getId() : 'desconocido';
      const docUrl = (doc && typeof doc.getUrl === 'function') ? doc.getUrl() : '(sin URL)';
      Logger.log('Placeholder faltante (%s): %s\nDocId=%s\nDocUrl=%s', context, ph, docId, docUrl);
      throw new Error('Placeholder faltante en plantilla ' + context + ': ' + ph);
    }
  });
}

function safeRemoveElement_(body, element){
  // Remueve un elemento de forma segura, evitando eliminar el último párrafo del documento
  // Retorna true si el elemento fue eliminado, false si solo fue limpiado
  if (!body || !element) return false;
  try {
    const index = body.getChildIndex(element);
    const numChildren = body.getNumChildren();
    
    // Si es el último elemento Y es un párrafo, solo limpiarlo en lugar de eliminarlo
    if (index === numChildren - 1 && element.getType && element.getType() === DocumentApp.ElementType.PARAGRAPH){
      const para = element.asParagraph();
      para.clear();
      // Dejar un párrafo vacío mínimo para que no cause problemas
      return false; // No fue eliminado, solo limpiado
    }
    
    // Para otros casos, remover normalmente
    element.removeFromParent();
    return true; // Fue eliminado exitosamente
  } catch(err){
    Logger.log('Error en safeRemoveElement_: ' + err);
    return false;
  }
}

function getReportTemplateId_(){
  const props = PropertiesService.getScriptProperties();
  const stored = props.getProperty(PROP_REPORT_TEMPLATE);
  if (stored) return stored;
  props.setProperty(PROP_REPORT_TEMPLATE, DEFAULT_REPORT_TEMPLATE_ID);
  return DEFAULT_REPORT_TEMPLATE_ID;
}

function getQuarterTemplateId_(){
  const props = PropertiesService.getScriptProperties();
  const stored = props.getProperty(PROP_REPORT_TEMPLATE_Q);
  if (stored) return stored;
  props.setProperty(PROP_REPORT_TEMPLATE_Q, DEFAULT_REPORT_TEMPLATE_Q_ID);
  return DEFAULT_REPORT_TEMPLATE_Q_ID;
}

function setCellParagraphAlignment_(cell, alignment){
  for (let i=0;i<cell.getNumChildren();i++){
    const child = cell.getChild(i);
    if (child && child.getType() === DocumentApp.ElementType.PARAGRAPH){
      child.asParagraph().setAlignment(alignment);
    }
  }
}

function applyHeaderStyle_(row, options){
  const bg = (options && options.background) || '#111111';
  const fg = (options && options.foreground) || '#ffffff';
  const align = (options && options.alignment) || DocumentApp.HorizontalAlignment.CENTER;
  row.setBackgroundColor(bg);
  for (let i=0;i<row.getNumCells();i++){
    const cell = row.getCell(i);
    if (!cell) continue;
    cell.setBackgroundColor(bg);
    cell.setPaddingTop(6);
    cell.setPaddingBottom(6);
    cell.setPaddingLeft(8);
    cell.setPaddingRight(8);
    const text = cell.editAsText();
    if (text && text.getText()){ text.setBold(true).setForegroundColor(fg); }
    setCellParagraphAlignment_(cell, align);
  }
  styleHeaderText_(row);
}

function applyZebraStripes_(table, startRow, colors){
  if (!table || !Array.isArray(colors) || !colors.length) return;
  for (let r=startRow;r<table.getNumRows();r++){
    const row = table.getRow(r);
    if (!row) continue;
    const color = colors[(r-startRow)%colors.length];
    row.setBackgroundColor(color);
  }
}

function setNumericAlignment_(table, columns, startRow){
  if (!table || !Array.isArray(columns)) return;
  const rowCount = table.getNumRows();
  columns.forEach(col=>{
    for (let r=startRow;r<rowCount;r++){
      if (col >= table.getRow(r).getNumCells()) continue;
      const cell = table.getCell(r, col);
      if (!cell) continue;
      setCellParagraphAlignment_(cell, DocumentApp.HorizontalAlignment.CENTER);
    }
  });
}

function styleMetadataTable_(table){
  if (!table) return;
  setTableNoBorders_(table);
  for (let r=0;r<table.getNumRows();r++){
    const row = table.getRow(r);
    if (!row) continue;
    for (let c=0;c<row.getNumCells();c++){
      const cell = row.getCell(c);
      if (!cell) continue;
      const txt = cell.editAsText();
      if (c===0){
        cell.setBackgroundColor('#f0f0f0');
        if (txt) txt.setBold(true);
      }
      if (txt){ txt.setFontSize(11); }
      setCellParagraphAlignment_(cell, DocumentApp.HorizontalAlignment.LEFT);
      cell.setPaddingTop(8);
      cell.setPaddingBottom(8);
      cell.setPaddingLeft(c===0?10:14);
      cell.setPaddingRight(14);
    }
  }
}

function buildMonthlyTableRows_(metricsMonths, targetMonth, metricsAll){
  const rows = [['Mes','Esp.','Pres.','Punt.','Tarde','Aus.','Just.','% Asist.','% Cumpl.','Score']];
  let highlightIndex = -1;
  const list = Array.isArray(metricsMonths) ? metricsMonths : [];
  list.forEach((m, idx)=>{
    const monthKey = typeof m.month === 'string' ? m.month : '';
    const label = monthNameEnglish_(monthKey) || monthKey || '—';
    const isTarget = targetMonth && targetMonth === monthKey;
    if (isTarget) highlightIndex = rows.length;
    rows.push([
      isTarget ? label + ' ★' : label,
      formatIntegerLabel_(m.expected),
      formatIntegerLabel_(m.present),
      formatIntegerLabel_(m.ontime),
      formatIntegerLabel_(m.late),
      formatIntegerLabel_(m.absent),
      formatIntegerLabel_(m.justifiedLate),
      formatPercentLabel_(m.attendance_pct),
      formatPercentLabel_(m.compliance_pct),
      formatPercentLabel_(m.total_pct)
    ]);
  });
  if (!list.length){
    highlightIndex = -1;
    rows.push(['Sin datos','0','0','0','0','0','0','—','—','—']);
  }
  if (metricsAll){
    rows.push([
      'TOTAL',
      formatIntegerLabel_(metricsAll.expected),
      formatIntegerLabel_(metricsAll.present),
      formatIntegerLabel_(metricsAll.ontime),
      formatIntegerLabel_(metricsAll.late),
      formatIntegerLabel_(metricsAll.absent),
      formatIntegerLabel_(metricsAll.justifiedLate),
      formatPercentLabel_(metricsAll.attendance_pct),
      formatPercentLabel_(metricsAll.compliance_pct),
      formatPercentLabel_(metricsAll.total_pct)
    ]);
  }
  return { rows, highlightIndex };
}

function insertSummaryTable_(body, metricsAll, periodLabel, markerText){
    if (!metricsAll) return null;
  const rows = [
    ['Periodo', periodLabel || '—'],
    ['Rango', (metricsAll.sinceISO||'—') + ' → ' + (metricsAll.toISO||'—')],
    ['Días esperados', formatIntegerLabel_(metricsAll.expected)],
    ['Asistencias', formatIntegerLabel_(metricsAll.present)],
    ['Puntuales', formatIntegerLabel_(metricsAll.ontime)],
    ['Tarde', formatIntegerLabel_(metricsAll.late)],
    ['Ausencias', formatIntegerLabel_(metricsAll.absent)],
    ['Justificados (tarde)', formatIntegerLabel_(metricsAll.justifiedLate)],
    ['% Asistencia', formatPercentLabel_(metricsAll.attendance_pct)],
    ['% Cumplimiento', formatPercentLabel_(metricsAll.compliance_pct)],
    ['Score Total', formatPercentLabel_(metricsAll.total_pct)]
  ];
  const markerToken = markerText || '{{ResumenMensual}}';
  const marker = body.findText(markerToken);
  let table = null;
  if (marker){
    let el = marker.getElement();
    while (el && el.getType() !== DocumentApp.ElementType.PARAGRAPH){
      el = el.getParent();
    }
    if (el){
      const index = body.getChildIndex(el);
      // Insertar primero, luego remover placeholder
      table = body.insertTable(index, rows);
      try { el.removeFromParent(); } catch(e){ Logger.log('No se pudo remover placeholder summary: ' + e); }
    }
  }
  if (!table) table = body.appendTable(rows);
  if (!table) return null;
  styleMetadataTable_(table);
  ensureSpacingAround_(body, table);
  return table;
}

function insertMonthlyChart_(body, metricsMonths){
  if (!body) return null;
  const placeholderRange = body.findText('{{ChartPlaceholder}}');
  let placeholderElement = null;
  let placeholderIndex = null;
  
  if (placeholderRange){
    let el = placeholderRange.getElement();
    while (el && el.getType() !== DocumentApp.ElementType.PARAGRAPH){
      el = el.getParent();
    }
    if (el){
      placeholderElement = el;
      placeholderIndex = body.getChildIndex(el);
    }
  }
  
  // Si no hay datos para gráfica, reemplazar con mensaje
  if (!Array.isArray(metricsMonths) || metricsMonths.length < 2){
    if (placeholderElement){
      try {
        placeholderElement.asParagraph().setText('(No hay suficientes datos para generar gráfica)');
        placeholderElement.asParagraph().setFontSize(9);
        placeholderElement.asParagraph().setForegroundColor('#999999');
      } catch(e){ Logger.log('Error al reemplazar placeholder chart: ' + e); }
    }
    return null;
  }
  
  const data = Charts.newDataTable();
  data.addColumn(Charts.ColumnType.STRING, 'Mes');
  data.addColumn(Charts.ColumnType.NUMBER, 'Asistencia %');
  data.addColumn(Charts.ColumnType.NUMBER, 'Cumplimiento %');
  metricsMonths.forEach(m=>{
    const label = monthNameEnglish_(m.month || '') || (m.month || '');
    const att = (typeof m.attendance_pct === 'number') ? m.attendance_pct : null;
    const comp = (typeof m.compliance_pct === 'number') ? m.compliance_pct : null;
    data.addRow([label, att, comp]);
  });
  
  const rowCount = data.getNumberOfRows ? data.getNumberOfRows() : metricsMonths.length;
  if (!rowCount){
    if (placeholderElement){
      try {
        placeholderElement.asParagraph().setText('(No hay datos para generar gráfica)');
        placeholderElement.asParagraph().setFontSize(9);
        placeholderElement.asParagraph().setForegroundColor('#999999');
      } catch(e){}
    }
    return null;
  }
  
  let chart, blob;
  try {
    chart = Charts.newLineChart()
      .setDataTable(data)
      .setDimensions(600, 320)
      .setCurveStyle(Charts.CurveStyle.SMOOTH)
      .setPointStyle(Charts.PointStyle.MEDIUM)
      .setTitle('Tendencia de asistencia')
      .setLegendPosition(Charts.Position.RIGHT)
      .setColors(['#1a73e8','#ea4335'])
      .setOption('vAxis', { format: '0"%"', viewWindow:{ min:0, max:100 } })
      .build();
    blob = chart.getAs('image/png');
  } catch(err){
    Logger.log('Error al generar gráfica mensual: ' + err);
    if (placeholderElement){
      try {
        placeholderElement.asParagraph().setText('(Error al generar gráfica)');
        placeholderElement.asParagraph().setFontSize(9);
        placeholderElement.asParagraph().setForegroundColor('#d93025');
      } catch(e){}
    }
    return null;
  }
  
  if (!blob){
    if (placeholderElement){
      try {
        placeholderElement.asParagraph().setText('(No se pudo generar imagen de gráfica)');
        placeholderElement.asParagraph().setFontSize(9);
        placeholderElement.asParagraph().setForegroundColor('#999999');
      } catch(e){}
    }
    return null;
  }
  
  let img = null;
  if (placeholderElement && placeholderIndex !== null){
    // Insertar primero, luego remover placeholder
    img = body.insertImage(placeholderIndex, blob);
    try { placeholderElement.removeFromParent(); } catch(e){ Logger.log('No se pudo remover placeholder chart mensual: ' + e); }
  } else {
    img = body.appendImage(blob);
  }
  
  // Limpiar cualquier instancia restante del placeholder en todo el documento
  try {
    let found = body.findText('{{ChartPlaceholder}}');
    while (found) {
      const foundEl = found.getElement();
      if (foundEl && foundEl.getType() === DocumentApp.ElementType.TEXT) {
        foundEl.asText().setText(foundEl.asText().getText().replace('{{ChartPlaceholder}}', ''));
      }
      found = body.findText('{{ChartPlaceholder}}', found);
    }
  } catch(e){ Logger.log('Error limpiando placeholders restantes: ' + e); }
  
  return img;
}

function insertMonthlyTable_(body, rowsInfo){
  const rows = rowsInfo && Array.isArray(rowsInfo.rows) ? rowsInfo.rows : [];
  if (!rows.length) return null;
  const range = body.findText('{{TablaMensual}}');
  let insertIndex = null;
  let element = null;
  if (range){
    element = range.getElement();
    while (element && element.getType() !== DocumentApp.ElementType.PARAGRAPH){
      element = element.getParent();
    }
    if (element && element.getParent() && element.getParent().getType() === DocumentApp.ElementType.BODY_SECTION){
      insertIndex = body.getChildIndex(element);
    }
  }
  let table = null;
  if (insertIndex != null){
    // Insertar primero, luego remover placeholder
    table = body.insertTable(insertIndex, rows);
    if (element){
      try { element.removeFromParent(); } catch(e){ Logger.log('No se pudo remover placeholder tabla mensual: ' + e); }
    }
  }
  if (!table) table = body.appendTable(rows);
  if (!table) return null;
  setTableNoBorders_(table);
  if (table.getNumRows() > 0){
    const headerRow = table.getRow(0);
    applyHeaderStyle_(headerRow, { background:'#202124', foreground:'#ffffff' });
    // Ajustar tamaño de fuente en encabezados
    for (let c=0; c<headerRow.getNumCells(); c++){
      const cell = headerRow.getCell(c);
      if (cell){
        const txt = cell.editAsText();
        if (txt) txt.setFontSize(9);
      }
    }
    setNumericAlignment_(table, [1,2,3,4,5,6,7,8,9], 1);
    applyZebraStripes_(table, 1, ['#ffffff','#f1f3f4']);
  }
  const hi = rowsInfo.highlightIndex;
  if (hi != null && hi >= 1 && hi < table.getNumRows()){
    const highlightRow = table.getRow(hi);
    highlightRow.setBackgroundColor('#e8f0fe');
    highlightRow.getCell(0).editAsText().setBold(true);
  }
  return table;
}

function insertQuarterChart_(body, people){
  if (!body || !Array.isArray(people) || !people.length) return null;
  const filtered = people.filter(p => typeof p.attendance_pct === 'number' && typeof p.compliance_pct === 'number');
  if (!filtered.length) return null;
  const data = Charts.newDataTable();
  data.addColumn(Charts.ColumnType.STRING, 'Persona');
  data.addColumn(Charts.ColumnType.NUMBER, 'Asistencia %');
  data.addColumn(Charts.ColumnType.NUMBER, 'Cumplimiento %');
  filtered.forEach(p=>{
    let label = p.name || (p.email || 'Persona');
    if (label.length > 18) label = label.slice(0, 16) + '…';
    data.addRow([label, p.attendance_pct, p.compliance_pct]);
  });
  const chart = Charts.newColumnChart()
    .setDataTable(data)
    .setDimensions(600, 320)
    .setTitle('Métricas por persona')
    .setLegendPosition(Charts.Position.BOTTOM)
    .setColors(['#1a73e8','#34a853'])
    .setOption('vAxis', { format: '0"%"', viewWindow:{ min:0, max:100 } })
    .build();
  const blob = chart.getAs('image/png');
  if (!blob) return null;
  let img = null;
  const placeholderRange = body.findText('{{QuarterChart}}');
  if (placeholderRange){
    let el = placeholderRange.getElement();
    while (el && el.getType() !== DocumentApp.ElementType.PARAGRAPH){ el = el.getParent(); }
    if (el){
      const insertIndex = body.getChildIndex(el);
      // Insertar primero, luego remover placeholder
      img = body.insertImage(insertIndex, blob);
      try { el.removeFromParent(); } catch(e){ Logger.log('No se pudo remover placeholder chart quarter: ' + e); }
    }
  }
  if (!img) img = body.appendImage(blob);
  return img;
}

function renderMonthlyReport_(res, monthKey){
  const sanitized = sanitizeReportPayload_(Object.assign({}, res, { monthKey }));
  const { person, metricsAll } = sanitized;
  const filenameSeed = `${person.name || person.email || 'reporte'}-${metricsAll.sinceISO || ''}-${metricsAll.toISO || ''}`;
  const baseFileName = createSafeFileName_(filenameSeed);
  const pdf = renderMonthlyPdfHtml_(sanitized, monthKey, { baseFileName });
  if (pdf && typeof pdf.setName === 'function'){
    pdf.setName(baseFileName + '.pdf');
  }
  return pdf;
}

function storePdfAndGetUrl_(blob){
  const folder = (function(){
    const props = PropertiesService.getScriptProperties();
    const key = PROP_REPORT_FOLDER_MONTHLY;
    const existing = props.getProperty(key);
    if (existing){
      try { return DriveApp.getFolderById(existing); } catch(err){}
    }
    const parent = DriveApp.getRootFolder();
    const newFolder = parent.createFolder(REPORT_FOLDER_NAME_MONTHLY);
    props.setProperty(key, newFolder.getId());
    return newFolder;
  })();
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const id = file.getId();
  const viewUrl = file.getUrl();
  const previewUrl = 'https://drive.google.com/file/d/' + id + '/preview';
  const downloadUrl = 'https://drive.google.com/uc?export=download&id=' + id;
  return { fileId:id, viewUrl, previewUrl, downloadUrl };
}

function generatePersonReport_(team, personKeyOrEmail, monthKey){
  const data = computePersonAll_(team, personKeyOrEmail);
  if (!data || !data.person){
    throw new Error('Persona no encontrada o sin datos');
  }
  const blob = renderMonthlyReport_(data, monthKey);
  const fileInfo = storePdfAndGetUrl_(blob);
  return {
    fileName: blob.getName(),
    person: data.person,
    month: monthKey || '',
    monthLabel: monthNameSpanish_(monthKey) || monthKey || 'Todos',
    generatedAt: new Date().toISOString(),
    fileId: fileInfo.fileId,
    viewUrl: fileInfo.viewUrl,
    previewUrl: fileInfo.previewUrl,
    downloadUrl: fileInfo.downloadUrl
  };
}

function generatePersonReportAPI(team, personKeyOrEmail, monthKey){
  const normTeam = normalizeTeam_(team);
  if (!normTeam){
    throw new Error('Equipo inválido');
  }
  const safeKey = String(personKeyOrEmail || '').trim();
  if (!safeKey){
    throw new Error('Parámetro personKeyOrEmail requerido');
  }
  let monthNorm = null;
  if (monthKey){
    if (/^\d{4}-\d{2}$/.test(monthKey)){
      monthNorm = monthKey;
    } else {
      const parsed = safeFromISO_(String(monthKey));
      if (!parsed) throw new Error('Mes inválido, usa formato YYYY-MM');
      monthNorm = iso_(parsed).slice(0,7);
    }
  }
  const result = generatePersonReport_(normTeam, safeKey, monthNorm);
  result.team = normTeam;
  return result;
}

function normalizeTeamStrict_(raw, context){
  const norm = normalizeTeam_(raw);
  const up = String(norm||'').toUpperCase();
  if (!up || !TEAMS_UP_SET.has(up)){
    _warn_(context + ' -> equipo inválido: ' + raw);
    return null;
  }
  return TEAM_CANON.get(up) || norm;
}

function countBusinessDays_(startDate, endDate){
  if (!startDate || !endDate) return 0;
  const start = dateOnly_(startDate);
  const end = dateOnly_(endDate);
  if (start.getTime() > end.getTime()) return 0;
  let days = 0;
  let d = new Date(start.getTime());
  while (d.getTime() <= end.getTime()){
    if (isMonToFri_(d)) days++;
    d = addDays_(d,1);
  }
  return days;
}

// Memo per ejecución para evitar lecturas repetidas pesadas
let __SS_MEMO = null;
const __READ_MEMO = { entries:null, overrides:null, justifications:null, schedules:null, wfh:null };
let __INDICES_MEMO = null;

function _clearExecutionCaches_(){
  __SS_MEMO = null;
  __READ_MEMO.entries = null;
  __READ_MEMO.overrides = null;
  __READ_MEMO.justifications = null;
  __READ_MEMO.schedules = null;
  __READ_MEMO.wfh = null;
  __INDICES_MEMO = null;
}

// //////////////////// Utils ////////////////////
function _ssid_(){ return PropertiesService.getScriptProperties().getProperty(PROP_SSID) || 'NO_SSID'; }
function _cache_(){ return CacheService.getScriptCache(); }
function _verGet_(){ return PropertiesService.getScriptProperties().getProperty(PROP_VER) || 'v0'; }

// MEMO por ejecución para no repetir DriveApp.getFileById/getLastUpdated.
// Se invalida explícitamente en _verBump_.
let __TOK_MEMO = null;
const CHANGE_TRIGGER_HANDLER = 'onSpreadsheetChange';
let __CHANGE_TRIGGER_ENSURED = false;

function _ensureChangeTrigger_(spreadsheet){
  if (__CHANGE_TRIGGER_ENSURED) return;
  const id = (()=>{
    if (spreadsheet && typeof spreadsheet.getId === 'function') return spreadsheet.getId();
    const ssid = _ssid_();
    return (ssid && ssid !== 'NO_SSID') ? ssid : null;
  })();
  if (!id) return;
  if (typeof ScriptApp === 'undefined' || !ScriptApp || typeof ScriptApp.getProjectTriggers !== 'function'){
    __CHANGE_TRIGGER_ENSURED = true;
    return;
  }
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const already = triggers.some(tr => {
      if (!tr || typeof tr.getHandlerFunction !== 'function') return false;
      if (tr.getHandlerFunction() !== CHANGE_TRIGGER_HANDLER) return false;
      if (typeof tr.getTriggerSourceId !== 'function') return false;
      return tr.getTriggerSourceId() === id;
    });
    if (!already){
      const target = spreadsheet || SpreadsheetApp.openById(id);
      ScriptApp.newTrigger(CHANGE_TRIGGER_HANDLER).forSpreadsheet(target).onChange().create();
      _info_('Trigger onChange creado para invalidar cachés automáticamente');
    }
    __CHANGE_TRIGGER_ENSURED = true;
  } catch(err){
    __CHANGE_TRIGGER_ENSURED = false;
    _warn_('ensureChangeTrigger falló: ' + err);
  }
}

function _verBump_(){
  PropertiesService.getScriptProperties().setProperty(PROP_VER, String(Date.now()));
  __TOK_MEMO = null; // asegura coherencia si se consulta el token después de bump
  _clearExecutionCaches_();
}

// INVALIDACIÓN DE CACHÉ TAMBIÉN POR EDICIÓN DE LA HOJA (fix: nueva gente aparece sin triggers)
function _lastUpdatedToken_(){
  try { _ensureChangeTrigger_(); } catch(e){ _warn_('No se pudo asegurar trigger onChange: ' + e); }
  if (__TOK_MEMO) return __TOK_MEMO;
  try{
    const ver = _verGet_();
    const id  = _ssid_();
    if (!id || id==='NO_SSID') { __TOK_MEMO = ver; return __TOK_MEMO; }
    const f = DriveApp.getFileById(id);
    const d = f.getLastUpdated();
    const ts = Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm'); // minuto-granular
    __TOK_MEMO = ver + '@' + ts;
    return __TOK_MEMO;
  }catch(e){
    __TOK_MEMO = _verGet_();
    return __TOK_MEMO;
  }
}

function _ckey_(){ const parts=[CACHE_PREFIX,_ssid_(),_lastUpdatedToken_()]; for (let i=0;i<arguments.length;i++) parts.push(String(arguments[i])); return parts.join('|'); }
function _cget_(k){ try{ const v=_cache_().get(k); return v?JSON.parse(v):null; }catch(e){ return null; } }
function _cput_(k,obj,ttl){ try{ const s=JSON.stringify(obj); if (s.length<=90000){ const t=Math.min(Math.max(Number(ttl||0)||0,0),CACHE_MAX_TTL); _cache_().put(k,s,t||60);} else { _warn_('Cache skip (too big): '+k); } }catch(e){ _warn_('Cache error: '+e); } }

function _cacheRemoveKey_(key){
  if (!key) return;
  try { _cache_().remove(key); } catch(e){}
}

function _purgeEntriesCache_(cacheKey, manifest){
  if (!cacheKey) return;
  _cacheRemoveKey_(cacheKey);
  _cacheRemoveKey_(cacheKey + '::manifest');
  if (manifest && Array.isArray(manifest.dateChunks)){
    manifest.dateChunks.forEach(meta=>{
      if (!meta || typeof meta.index === 'undefined') return;
      _cacheRemoveKey_(cacheKey + '::chunk::' + meta.index);
    });
  } else {
    const rowChunks = manifest ? Number(manifest.rowChunkCount || manifest.chunkCount || 0) : 0;
    for (let i=0;i<rowChunks;i++){
      _cacheRemoveKey_(cacheKey + '::chunk::' + i);
    }
  }
  const dsChunks = manifest ? Number(manifest.dayStatusChunkCount || manifest.dayStatusChunks || 0) : 0;
  for (let i=0;i<dsChunks;i++){
    _cacheRemoveKey_(cacheKey + '::ds::' + i);
  }
  _cacheRemoveKey_(cacheKey + '::roster');
}

function _readEntriesFromChunkCache_(cacheKey, opts){
  if (!cacheKey) return null;
  const manifestKey = cacheKey + '::manifest';
  const manifest = _cget_(manifestKey);
  if (!manifest || Number(manifest.version) !== ENTRY_CACHE_VERSION){
    if (manifest && manifest.version && Number(manifest.version) !== ENTRY_CACHE_VERSION){
      _purgeEntriesCache_(cacheKey, manifest);
    }
    return null;
  }

  const startISO = opts && opts.startISO ? String(opts.startISO) : null;
  const endISO = opts && opts.endISO ? String(opts.endISO) : null;
  const teamUpSet = (opts && opts.teamUpSet && opts.teamUpSet.size) ? opts.teamUpSet : null;
  const includeRoster = !!(opts && opts.includeRoster);

  const dateChunks = Array.isArray(manifest.dateChunks) ? manifest.dateChunks.slice() : [];
  let chunkMetas;
  if (dateChunks.length){
    chunkMetas = dateChunks.filter(meta=>{
      if (!meta) return false;
      const chunkStart = meta.startISO ? String(meta.startISO) : null;
      const chunkEnd = meta.endISO ? String(meta.endISO) : null;
      if (startISO && chunkEnd && chunkEnd < startISO) return false;
      if (endISO && chunkStart && chunkStart > endISO) return false;
      return true;
    });
  } else {
    const rowChunkCount = Number(manifest.rowChunkCount || manifest.chunkCount || 0);
    chunkMetas = [];
    for (let i=0;i<rowChunkCount;i++) chunkMetas.push({ index:i });
  }

  chunkMetas.sort((a,b)=>{
    const ia = typeof a.index === 'number'? a.index : 0;
    const ib = typeof b.index === 'number'? b.index : 0;
    return ia-ib;
  });

  const rows = [];
  for (let c=0;c<chunkMetas.length;c++){
    const meta = chunkMetas[c];
    const idx = typeof meta.index === 'number' ? meta.index : c;
    const chunk = _cget_(cacheKey + '::chunk::' + idx);
    if (!Array.isArray(chunk)){
      _purgeEntriesCache_(cacheKey, manifest);
      return null;
    }
    chunk.forEach(bucket=>{
      if (!Array.isArray(bucket) || bucket.length < 2) return;
      const bucketDateISO = String(bucket[0]||'').trim();
      if (!bucketDateISO) return;
      if (startISO && bucketDateISO < startISO) return;
      if (endISO && bucketDateISO > endISO) return;
      const bucketRows = Array.isArray(bucket[1]) ? bucket[1] : [];
      bucketRows.forEach(record=>{
        if (!Array.isArray(record) || record.length < 5) return;
        const name = String(record[0]||'').trim();
        const team = String(record[1]||'').trim();
        const teamUp = String(team||'').toUpperCase();
        if (teamUpSet && !teamUpSet.has(teamUp)) return;
        const minutesRaw = record[2];
        const email = String(record[3]||'').trim();
        const startISOValue = record[4] ? String(record[4]) : '';

        let minutes = null;
        if (minutesRaw !== null && minutesRaw !== undefined && minutesRaw !== ''){
          const candidate = Number(minutesRaw);
          if (Number.isFinite(candidate)) minutes = candidate;
        }
        const date = safeFromISO_(bucketDateISO);
        const startDate = startISOValue ? safeFromISO_(startISOValue) : null;
        rows.push({ name, team, date, minutes, email, startDate });
      });
    });
  }

  const dayStatusChunkCount = Number(manifest.dayStatusChunkCount || manifest.dayStatusChunks || 0);
  const dayStatusMap = new Map();
  for (let i=0;i<dayStatusChunkCount;i++){
    const chunk = _cget_(cacheKey + '::ds::' + i);
    if (!Array.isArray(chunk)){
      _purgeEntriesCache_(cacheKey, manifest);
      return null;
    }
    chunk.forEach(entry=>{
      if (!Array.isArray(entry) || entry.length < 2) return;
      const dateISO = String(entry[0]||'').trim();
      if (!dateISO) return;
      if (startISO && dateISO < startISO) return;
      if (endISO && dateISO > endISO) return;
      const status = String(entry[1]||'').trim();
      if (status) dayStatusMap.set(dateISO, status);
    });
  }

  let roster = null;
  if (includeRoster){
    roster = _readRosterCache_(cacheKey);
    if (!roster){
      return null;
    }
  }

  return { rows, dayStatusMap, roster, manifest };
}

function _storeEntriesChunkCache_(cacheKey, rows, dayStatusMap){
  if (!cacheKey) return;
  const manifestKey = cacheKey + '::manifest';
  const prevManifest = _cget_(manifestKey);
  _purgeEntriesCache_(cacheKey, prevManifest);

  let dateChunks = [];
  let minDateISO = null;
  let maxDateISO = null;
  let rosterPayload = [];
  if (Array.isArray(rows) && rows.length){
    const byDate = new Map();
    const dateList = [];
    const rosterMap = new Map();
    rows.forEach(r=>{
      if (!r) return;
      const name = String(r.name||'').trim();
      const emailRaw = String(r.email||'').trim();
      const email = emailRaw.toLowerCase();
      const teamNorm = normalizeTeam_(r.team);
      const teamUp = String(teamNorm||r.team||'').trim().toUpperCase();
      if (!teamUp || !TEAMS_UP_SET.has(teamUp)) return;
      const teamCanon = TEAM_CANON.get(teamUp) || teamNorm || r.team || '';
      const dateISO = r.date ? iso_(r.date) : null;
      if (!dateISO) return;
      const minutesRaw = r.minutes;
      let minutes = null;
      if (minutesRaw !== null && minutesRaw !== undefined && minutesRaw !== ''){
        const candidate = Number(minutesRaw);
        if (Number.isFinite(candidate)) minutes = candidate;
      }
      const startISO = r.startDate ? iso_(r.startDate) : null;

      if (!byDate.has(dateISO)){
        byDate.set(dateISO, []);
        dateList.push(dateISO);
      }
      byDate.get(dateISO).push([name, teamCanon, minutes, email, startISO]);

      const pKey = personKey_(name, email);
      const rosterKey = teamUp + '||' + pKey;
      if (!rosterMap.has(rosterKey)){
        rosterMap.set(rosterKey, {
          teamCanon,
          teamUp,
          key:pKey,
          name,
          email,
          startISO: startISO || null
        });
      } else {
        const cur = rosterMap.get(rosterKey);
        if (name && !cur.name) cur.name = name;
        if (email && !cur.email) cur.email = email;
        if (startISO){
          if (!cur.startISO || startISO < cur.startISO) cur.startISO = startISO;
        }
      }
    });

    dateList.sort();
    minDateISO = dateList.length ? dateList[0] : null;
    maxDateISO = dateList.length ? dateList[dateList.length-1] : null;

    let chunkIndex = 0;
    let chunkDates = [];
    let chunkPayload = [];
    dateList.forEach(dateISO=>{
      const bucket = byDate.get(dateISO) || [];
      chunkDates.push(dateISO);
      chunkPayload.push([dateISO, bucket]);
      if (chunkDates.length >= ENTRY_CACHE_DATES_PER_CHUNK){
        _cput_(cacheKey + '::chunk::' + chunkIndex, chunkPayload, TTL.entries);
        dateChunks.push({ index:chunkIndex, startISO:chunkDates[0], endISO:chunkDates[chunkDates.length-1] });
        chunkIndex++;
        chunkDates = [];
        chunkPayload = [];
      }
    });
    if (chunkPayload.length){
      _cput_(cacheKey + '::chunk::' + chunkIndex, chunkPayload, TTL.entries);
      dateChunks.push({ index:chunkIndex, startISO:chunkPayload[0][0], endISO:chunkPayload[chunkPayload.length-1][0] });
    }

    rosterPayload = [];
    rosterMap.forEach(info=>{
      rosterPayload.push([info.teamUp, info.key, info.name, info.email, info.teamCanon, info.startISO || null]);
    });
    if (rosterPayload.length){
      _cput_(cacheKey + '::roster', rosterPayload, TTL.entries);
    }
  }

  let dayStatusChunkCount = 0;
  if (dayStatusMap && typeof dayStatusMap.forEach === 'function' && dayStatusMap.size){
    let chunk = [];
    dayStatusMap.forEach((status, dateISO)=>{
      chunk.push([String(dateISO||'').trim(), String(status||'').trim()]);
      if (chunk.length >= ENTRY_CACHE_DAYSTATUS_CHUNK_SIZE){
        _cput_(cacheKey + '::ds::' + dayStatusChunkCount, chunk, TTL.entries);
        dayStatusChunkCount++;
        chunk = [];
      }
    });
    if (chunk.length){
      _cput_(cacheKey + '::ds::' + dayStatusChunkCount, chunk, TTL.entries);
      dayStatusChunkCount++;
    }
  }

  const manifest = {
    version: ENTRY_CACHE_VERSION,
    dateChunks,
    dayStatusChunkCount,
    totalRows: Array.isArray(rows)? rows.length : 0,
    minDateISO,
    maxDateISO,
    rosterSize: Array.isArray(rosterPayload)? rosterPayload.length : 0
  };
  _cput_(manifestKey, manifest, TTL.entries);
}

function _readRosterCache_(cacheKey){
  if (!cacheKey) return null;
  const data = _cget_(cacheKey + '::roster');
  if (!Array.isArray(data) || !data.length) return null;
  const roster = new Map();
  data.forEach(entry=>{
    if (!Array.isArray(entry) || entry.length < 6) return;
    const teamUp = String(entry[0]||'').toUpperCase();
    const pKey = String(entry[1]||'').trim();
    const name = String(entry[2]||'').trim();
    const email = String(entry[3]||'').trim();
    const teamCanon = String(entry[4]||'').trim();
    const startISO = entry[5] ? String(entry[5]) : '';
    if (!teamUp || !pKey) return;
    const key = teamUp + '||' + pKey;
    roster.set(key, {
      key: pKey,
      name,
      email,
      team: teamCanon || (TEAM_CANON.get(teamUp) || ''),
      startDate: startISO ? safeFromISO_(startISO) : null
    });
  });
  return roster;
}

function getSS_(){
  if (__SS_MEMO) return __SS_MEMO;
  const id=_ssid_();
  if (!id || id==='NO_SSID') throw new Error('Ejecuta setup() primero.');
  __SS_MEMO = SpreadsheetApp.openById(id);
  return __SS_MEMO;
}
function getSheetUrl_(){ try{ return getSS_().getUrl(); }catch(e){ return ''; } }

function iso_(d){ return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function isoDateTime_(d){
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, TZ, "yyyy-MM-dd'T'HH:mm:ss");
}
function ym_(d){ return Utilities.formatDate(d, TZ, 'yyyy-MM'); }
function dateOnly_(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0,0,0,0); }
function safeFromISO_(s){ if (typeof s!=='string') return null; const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return null; const dt=new Date(+m[1],+m[2]-1,+m[3]); return isNaN(dt.getTime())?null:dateOnly_(dt); }
function addDays_(d,n){ return new Date(d.getTime()+n*86400000); }
function isMonToFri_(d){ const u=+Utilities.formatDate(d,TZ,'u'); return u>=1 && u<=5; }

const TEAM_CANON = (()=>{ const M=new Map(); TEAMS_ALLOWED.forEach(t=>M.set(t.toUpperCase(), t)); return M;})();
const TEAMS_UP_SET = new Set(TEAMS_ALLOWED.map(t=>t.toUpperCase()));
function normalizeTeam_(t){
  if (!t) return '';
  const raw = String(t).trim();
  const upper = raw.toUpperCase();
  return TEAM_CANON.get(upper) || raw;
}
function personKey_(name,email){
  const e=String(email||'').trim().toLowerCase();
  if (e) return 'e:'+e;
  const n=String(name||'').trim().toLowerCase();
  return 'n:'+n;
}

function minutesToHHMMSS_(min){ if (min==null || isNaN(min)) return '—'; let total=Math.round(min*60); const h=Math.floor(total/3600), m=Math.floor((total%3600)/60), s=total%60; const p=n=>n<10?'0'+n:n; return `${p(h)}:${p(m)}:${p(s)}`; }
function minutesToHHMM_(min){ if (min==null || isNaN(min)) return '—'; const h=Math.floor(min/60), m=min%60; const p=n=>n<10?'0'+n:n; return `${p(h)}:${p(m)}`; }
const _RE_HHMMSS_AP = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i;
function timeToMinutes_(v){
  if (v==null || v==='') return null;
  if (Object.prototype.toString.call(v)==='[object Date]'){ const H=+Utilities.formatDate(v,TZ,'H'), M=+Utilities.formatDate(v,TZ,'m'), S=+Utilities.formatDate(v,TZ,'s'); return H*60+M+(S>0?S/60:0); }
  if (typeof v==='number') return Math.round(v*1440);
  const s=String(v).trim(); const m=s.match(_RE_HHMMSS_AP); if (!m) return null;
  let hh=+m[1], mm=+m[2], ss=+(m[3]||0); const ap=m[4]?m[4].toUpperCase():'';
  if (ap==='PM'&&hh<12) hh+=12; if (ap==='AM'&&hh===12) hh=0;
  return hh*60+mm+(ss>0?ss/60:0);
}
const DEFAULT_THRESHOLD_MIN = (()=>{ const [h,m]=SCHEDULE_HHMM.split(':').map(Number); return h*60+m+GRACE_MINUTES; })();

// //////////////////// Setup ////////////////////
function setup(){
  const ss = SpreadsheetApp.create('Asistencia — NUEVO');
  PropertiesService.getScriptProperties().setProperty(PROP_SSID, ss.getId());

  // Entries
  const shE = ss.getSheets()[0]; shE.setName(SH_ENTRIES);
  const HDR_E = ['Name','IMER','Team','Date','Earliest Swipe Time','Email','Start Date','Day Status'];
  shE.getRange(1,1,1,HDR_E.length).setValues([HDR_E]);
  shE.getRange('D:D').setNumberFormat('yyyy-MM-dd');
  shE.getRange('E:E').setNumberFormat('hh:mm:ss AM/PM');
  shE.getRange('G:G').setNumberFormat('yyyy-MM-dd');
  shE.getRange('C:C').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(TEAMS_ALLOWED,true).build());

  // Overrides
  const shO = ss.insertSheet(SH_OVERRIDES);
  shO.getRange(1,1,1,4).setValues([['Date','Status','Team','Email']]);
  shO.getRange('A:A').setNumberFormat('yyyy-MM-dd');
  shO.getRange('C:C').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(TEAMS_ALLOWED.concat(['']),true).build());

  // Justifications
  const shJ = ss.insertSheet(SH_JUST);
  shJ.getRange(1,1,1,6).setValues([['Date','Team','Email','Name','Justified','Flag']]);
  shJ.getRange('A:A').setNumberFormat('yyyy-MM-dd');

  // Schedules
  const shS = ss.insertSheet(SH_SCHED);
  shS.getRange(1,1,1,5).setValues([['Effective From','Start Time','Grace Minutes','Team','Email']]);
  shS.getRange('A:A').setNumberFormat('yyyy-MM-dd');
  shS.getRange('C:C').setNumberFormat('0');
  shS.getRange('D:D').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(TEAMS_ALLOWED.concat(['']), true).build());

  // Log
  ensureLogSheet_();

  Logger.log('Spreadsheet creado: ' + ss.getUrl());
  _ensureChangeTrigger_(ss);
  _verBump_(); // invalida cache keys
  return ss.getUrl();
}

// //////////////////// Lecturas base ////////////////////
// Nota: Sheets a veces devuelve fechas como texto (p.ej. "6/10/2025" o "05-01-2025").
// Aquí parseamos de forma determinista para evitar cortes de rango.
function parseCellDate_(v){
  if (v == null || v === '') return null;
  if (Object.prototype.toString.call(v) === '[object Date]') return dateOnly_(v);

  // Sheets/Excel serial date (días desde 1899-12-30)
  if (typeof v === 'number' && Number.isFinite(v)){
    const base = new Date(Date.UTC(1899, 11, 30));
    const d = new Date(base.getTime() + Math.round(v) * 86400000);
    return isNaN(d.getTime()) ? null : dateOnly_(d);
  }

  const s = String(v || '').trim();
  if (!s) return null;
  // Si viene como "mm/dd/yyyy 00:00:00" o "yyyy-mm-ddT..." quedarnos con el token fecha.
  const token = String(s.split(/[\sT]/)[0] || '').replace(/,+$/,'').trim();
  const str = token || s;
  const norm = String(str).replace(/[.\u2013\u2014\u2212]/g, '-');

  // yyyy-mm-dd o yyyy/mm/dd (no ambiguo)
  let m = norm.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m){
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = new Date(y, mo-1, d);
    if (!isNaN(dt.getTime()) && dt.getFullYear()===y && dt.getMonth()===(mo-1) && dt.getDate()===d){
      return dateOnly_(dt);
    }
    return null;
  }

  // mm/dd/yyyy o dd/mm/yyyy (posible ambigüedad) → preferimos MDY (export típico de Sheets)
  m = norm.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m){
    const a = +m[1], b = +m[2], y = +m[3];

    function build(mo, d){
      const dt = new Date(y, mo-1, d);
      if (isNaN(dt.getTime())) return null;
      if (dt.getFullYear()!==y || dt.getMonth()!==(mo-1) || dt.getDate()!==d) return null;
      return dateOnly_(dt);
    }

    const asMDY = build(a, b); // mm/dd/yyyy
    const asDMY = build(b, a); // dd/mm/yyyy

    if (asMDY && !asDMY) return asMDY;
    if (!asMDY && asDMY) return asDMY;
    if (!asMDY && !asDMY) return null;
    return asMDY;
  }

  const d = new Date(v);
  return isNaN(d.getTime()) ? null : dateOnly_(d);
}

function readEntries_(){
  _validateSheetStructure_();
  if (__READ_MEMO.entries) return __READ_MEMO.entries;
  const cacheKey = _ckey_('entries');

  const chunkCached = _readEntriesFromChunkCache_(cacheKey);
  if (chunkCached){
    __READ_MEMO.entries = chunkCached;
    __INDICES_MEMO = null;
    return chunkCached;
  }

  const cached = _cget_(cacheKey);
  if (cached){
    const rowsCached = (cached.rows||[]).map(r=>({
      name:r.name,
      team:r.team,
      date:r.date? new Date(r.date) : null,
      minutes: r.minutes!=null ? Number(r.minutes) : null,
      email: r.email,
      startDate: r.startDate? new Date(r.startDate) : null
    }));
    const mapCached = new Map(cached.dayStatusMap || []);
    const resCached = { rows: rowsCached, dayStatusMap: mapCached };
    __READ_MEMO.entries = resCached;
    __INDICES_MEMO = null;
    _storeEntriesChunkCache_(cacheKey, rowsCached, mapCached);
    return resCached;
  }
  const sh = getSS_().getSheetByName(SH_ENTRIES);
  if (!sh || sh.getLastRow()<2){
    const empty = { rows:[], dayStatusMap:new Map() };
    __READ_MEMO.entries = empty;
    __INDICES_MEMO = null;
    _storeEntriesChunkCache_(cacheKey, empty.rows, empty.dayStatusMap);
    return empty;
  }
  const totalRows = sh.getLastRow()-1;
  if (totalRows > MAX_ENTRY_ROWS){
    _warn_('Entries excede ' + MAX_ENTRY_ROWS + ' filas; solo se leerán las últimas ' + MAX_ENTRY_ROWS);
  }
  const startRow = Math.max(2, totalRows - MAX_ENTRY_ROWS + 2);
  const numRows = sh.getLastRow() - startRow + 1;
  const lastCol = sh.getLastColumn();
  const vals = sh.getRange(startRow,1,numRows,lastCol).getValues();
  const header = sh.getRange(1,1,1,lastCol).getValues()[0].map(v=>String(v||'').trim());
  const idx = name => header.findIndex(h=>h.toLowerCase()===name.toLowerCase());

  const iName = idx('Name'), iIMER = idx('IMER'), iTeam = idx('Team'), iDate = idx('Date'),
        iTime = idx('Earliest Swipe Time'), iEmail = idx('Email'), iStart = idx('Start Date'),
        iDayS = idx('Day Status');

  const rows=[], dayStatusMap=new Map();

  // En algunos imports/exports, la columna TEAM puede venir vacía en filas recientes.
  // Si TEAM falta, inferimos por email/nombre usando filas históricas donde sí existe TEAM.
  const teamByEmail = new Map(); // email -> { team, ts }
  const teamByName  = new Map(); // canonName -> { team, ts }
  const rawRows = [];

  function normalizeTeamOrNull_(raw){
    const norm = normalizeTeam_(raw);
    const up = String(norm||'').toUpperCase();
    if (!up || !TEAMS_UP_SET.has(up)) return null;
    return TEAM_CANON.get(up) || norm;
  }

  vals.forEach((r, offsetIdx)=>{
    const rowNum = startRow + offsetIdx;
    const name = String(iName>=0 && r[iName]!=null ? r[iName] : '').trim();
    const date = iDate>=0 ? parseCellDate_(r[iDate]) : null;
    if (!name || !date){
      _warn_('Fila descartada en Entries fila '+rowNum+': name='+name+', date='+r[iDate]);
      return;
    }

    const minutes = (iTime>=0? timeToMinutes_(r[iTime]) : null);
    const emailRaw = (iEmail>=0? String(r[iEmail]||'').trim() : '');
    const imerRaw  = (iIMER>=0? String(r[iIMER]||'').trim() : '');
    const email = (emailRaw || imerRaw || '').toLowerCase();
    const startDate = (iStart>=0? parseCellDate_(r[iStart]) : null);

    const teamRaw = iTeam>=0 ? r[iTeam] : null;
    const team = normalizeTeamOrNull_(teamRaw);

    const dISO = iso_(date);
    if (iDayS>=0 && dISO){
      const ds=String(r[iDayS]||'').trim();
      if (ds) dayStatusMap.set(dISO, ds);
    }

    rawRows.push({ name, team, date, minutes, email, startDate });

    if (team){
      const ts = date.getTime();
      if (email){
        const cur = teamByEmail.get(email);
        if (!cur || ts > cur.ts) teamByEmail.set(email, { team, ts });
      }
      const nk = _canonStr_(name);
      if (nk){
        const cur = teamByName.get(nk);
        if (!cur || ts > cur.ts) teamByName.set(nk, { team, ts });
      }
    }
  });

  let missingTeam = 0;
  let inferredTeam = 0;
  let droppedNoTeam = 0;
  rawRows.forEach(p=>{
    let team = p.team;
    if (!team){
      missingTeam++;
      if (p.email && teamByEmail.has(p.email)){
        team = teamByEmail.get(p.email).team;
        inferredTeam++;
      } else {
        const nk = _canonStr_(p.name);
        if (nk && teamByName.has(nk)){
          team = teamByName.get(nk).team;
          inferredTeam++;
        }
      }
    }
    if (!team){
      droppedNoTeam++;
      return;
    }
    rows.push({ name:p.name, team, date:p.date, minutes:p.minutes, email:p.email, startDate:p.startDate });
  });

  if (missingTeam){
    _warn_(`Entries: ${missingTeam} fila(s) con TEAM vacío/ inválido; ${inferredTeam} inferidas por email/nombre; ${droppedNoTeam} descartadas.`);
  }
  const result = { rows, dayStatusMap };
  __READ_MEMO.entries = result;
  __INDICES_MEMO = null;
  _storeEntriesChunkCache_(cacheKey, rows, dayStatusMap);
  return result;
}

function _filterEntriesRows_(rows, startDate, endDate, teamUpSet){
  if (!Array.isArray(rows) || !rows.length) return [];
  const startTime = startDate ? startDate.getTime() : null;
  const endTime = endDate ? endDate.getTime() : null;
  return rows.filter(r=>{
    if (!r || !r.date) return false;
    const time = r.date.getTime();
    if (startTime && time < startTime) return false;
    if (endTime && time > endTime) return false;
    if (teamUpSet){
      const teamUp = String(r.team||'').toUpperCase();
      if (!teamUpSet.has(teamUp)) return false;
    }
    return true;
  });
}

function _filterDayStatusMap_(dayStatusMap, startISO, endISO){
  const filtered = new Map();
  if (!dayStatusMap || typeof dayStatusMap.forEach !== 'function') return filtered;
  dayStatusMap.forEach((status, dateISO)=>{
    if (!dateISO) return;
    if (startISO && dateISO < startISO) return;
    if (endISO && dateISO > endISO) return;
    filtered.set(dateISO, status);
  });
  return filtered;
}

function readEntriesWindow_(startISO, endISO, options){
  const startDate = startISO ? safeFromISO_(String(startISO)) : null;
  const endDate = endISO ? safeFromISO_(String(endISO)) : null;
  const startCanon = startDate ? iso_(startDate) : null;
  const endCanon = endDate ? iso_(endDate) : null;

  let teamUpSet = null;
  if (options && options.teams){
    const list = Array.isArray(options.teams) ? options.teams : [options.teams];
    const set = new Set();
    list.forEach(team=>{
      const norm = normalizeTeam_(team);
      const up = String(norm || team || '').trim().toUpperCase();
      if (up) set.add(up);
    });
    if (set.size) teamUpSet = set;
  }
  const includeRoster = !!(options && options.includeRoster);

  const cacheKey = _ckey_('entries');
  const cached = _readEntriesFromChunkCache_(cacheKey, {
    startISO: startCanon,
    endISO: endCanon,
    teamUpSet,
    includeRoster
  });
  if (cached){
    const out = {
      rows: cached.rows,
      dayStatusMap: cached.dayStatusMap
    };
    if (includeRoster) out.roster = cached.roster;
    if (cached.manifest) out.manifest = cached.manifest;
    return out;
  }

  const full = readEntries_();
  const rows = _filterEntriesRows_(full.rows, startDate, endDate, teamUpSet);
  const dayStatusMap = _filterDayStatusMap_(full.dayStatusMap, startCanon, endCanon);
  const result = { rows, dayStatusMap };
  if (includeRoster){
    result.roster = _readRosterCache_(cacheKey) || buildIndices_(full.rows).roster;
  }
  const manifest = _cget_(cacheKey + '::manifest');
  if (manifest && Number(manifest.version) === ENTRY_CACHE_VERSION) result.manifest = manifest;
  return result;
}

function _getEntriesSafe_(){
  try{ return readEntries_(); }catch(e){ __READ_MEMO.entries=null; __INDICES_MEMO=null; throw e; }
}

function readOverrides_(){
  _validateSheetStructure_();
  if (__READ_MEMO.overrides) return __READ_MEMO.overrides;
  const maps = { global:new Map(), byTeam:new Map(), byPerson:new Map() };
  const sh = getSS_().getSheetByName(SH_OVERRIDES);
  if (!sh || sh.getLastRow()<2){
    __READ_MEMO.overrides = maps;
    return maps;
  }
  const lastCol = sh.getLastColumn();
  const header = sh.getRange(1,1,1,lastCol).getValues()[0].map(v=>String(v||'').trim().toLowerCase());
  const iDate=header.indexOf('date'), iStat=header.indexOf('status'), iTeam=header.indexOf('team'), iEmail=header.indexOf('email');
  if (iDate<0 || iStat<0){
    __READ_MEMO.overrides = maps;
    return maps;
  }

  const vals = sh.getRange(2,1,sh.getLastRow()-1,lastCol).getValues();
  vals.forEach(r=>{
    const d=parseCellDate_((iDate>=0)? r[iDate] : null);
    const s=String(iStat>=0 && r[iStat]!=null ? r[iStat] : '').trim();
    if (!d || !s) return;
    const dISO=iso_(d);
    const team = (iTeam>=0 && r[iTeam]) ? normalizeTeam_(r[iTeam]) : null;
    const email= (iEmail>=0 && r[iEmail])? String(r[iEmail]).trim() : null;
    if (email){
      const pk=String(email).toLowerCase();
      if (!maps.byPerson.has(dISO)) maps.byPerson.set(dISO,new Map());
      maps.byPerson.get(dISO).set(pk, s);
    } else if (team){
      const tUp=team.toUpperCase();
      if (!maps.byTeam.has(dISO)) maps.byTeam.set(dISO,new Map());
      maps.byTeam.get(dISO).set(tUp, s);
    } else {
      maps.global.set(dISO, s);
    }
  });
  __READ_MEMO.overrides = maps;
  return maps;
}

function _getOverridesSafe_(){
  try{ return readOverrides_(); }catch(e){ __READ_MEMO.overrides=null; throw e; }
}

// //////////////////// Justifications robusto ////////////////////
const JUST_HDRS = {
  date:       ['date','fecha'],
  team:       ['team','equipo'],
  email:      ['email','correo','mail','e-mail','email address','correo electrónico','correo electronico'],
  name:       ['name','nombre'],
  justified:  ['justified','justificado','justificacion','justificación','mark'],
  flag:       ['flag','marcador','mark','etiqueta','tag'],
  note:       ['note','justification note','justification','detalle','detalle justificacion','nota'],
  actorEmail: ['actor email','actor','actor correo','handled by','justified by','autorizo','autor','autor email','reviewed by'],
  updatedAt:  ['updated at','timestamp','updated','actualizado','last updated','ultima actualizacion','última actualización']
};
function _canonStr_(s){ return String(s||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
function _findIndexByAliases_(hdrCanonList, aliases){ const alias = new Set(aliases.map(_canonStr_)); for (let i=0;i<hdrCanonList.length;i++){ if (alias.has(hdrCanonList[i])) return i+1; } return 0; }

function normalizeFlagInput_(flag){
  const raw = _canonStr_(flag);
  if (raw === 'justificado' || raw === 'justified') return 'justified';
  if (['bad','bad data','maladata','mala data','mala'].includes(raw)) return 'bad';
  if (raw === 'sin marcador' || raw === '') return 'none';
  return String(flag == null ? '' : flag).trim().toLowerCase() || 'none';
}

function ensureJustSheet_(){
  const ss=getSS_();
  let sh = ss.getSheetByName(SH_JUST);
  if (!sh){
    sh = ss.insertSheet(SH_JUST);
    sh.getRange(1,1,1,9).setValues([['Date','Team','Email','Name','Justified','Flag','Note','Actor Email','Updated At']]);
  } else {
    if (sh.getLastRow()<1) sh.insertRows(1,1);
    const v=String(sh.getRange(1,1).getValue()||'').trim();
    if (!v) sh.getRange(1,1,1,9).setValues([['Date','Team','Email','Name','Justified','Flag','Note','Actor Email','Updated At']]);
  }
  sh.getRange('A:A').setNumberFormat('yyyy-MM-dd');
  return sh;
}
function _ensureJustColumnsAndIndices_(){
  const sh = ensureJustSheet_();

  const scanCols = Math.max(12, Number(sh.getLastColumn()));
  const hdrVals  = sh.getRange(1, 1, 1, scanCols).getValues()[0];
  let hdrCanon   = hdrVals.map(_canonStr_);

  const hasJust  = hdrCanon.includes('justified');
  const idxMark  = hdrCanon.indexOf('mark');
  if (!hasJust && idxMark >= 0) {
    sh.getRange(1, idxMark + 1).setValue('Justified');
    hdrCanon[idxMark] = 'justified';
  }

  function columnIndex(aliasList, fallbackTitle){
    const idx = _findIndexByAliases_(hdrCanon, aliasList);
    if (idx > 0) return idx;
    const existing = hdrVals.findIndex(v => String(v||'').trim().toLowerCase()===fallbackTitle.toLowerCase());
    if (existing >= 0) return existing+1;
    const nc = Number(sh.getLastColumn()) + 1;
    sh.insertColumnAfter(sh.getLastColumn());
    sh.getRange(1, nc).setValue(fallbackTitle);
    return nc;
  }

  let cDate   = columnIndex(JUST_HDRS.date, 'Date');
  let cTeam   = columnIndex(JUST_HDRS.team, 'Team');
  let cEmail  = columnIndex(JUST_HDRS.email, 'Email');
  let cName   = columnIndex(JUST_HDRS.name, 'Name');
  let cJust   = columnIndex(JUST_HDRS.justified, 'Justified');
  let cFlag   = columnIndex(JUST_HDRS.flag, 'Flag');
  let cNote   = columnIndex(JUST_HDRS.note, 'Note');
  let cActor  = columnIndex(JUST_HDRS.actorEmail, 'Actor Email');
  let cUpdated= columnIndex(JUST_HDRS.updatedAt, 'Updated At');

  const maxRows = Math.max(1, Number(sh.getMaxRows()));
  if (maxRows > 1) {
    sh.getRange(2, cDate, maxRows - 1, 1).setNumberFormat('yyyy-MM-dd');
    if (cUpdated > 0) {
      sh.getRange(2, cUpdated, maxRows - 1, 1).setNumberFormat('yyyy-MM-dd HH:mm:ss');
    }
  }

  const lastCol = Number(sh.getLastColumn());
  return { sh, cDate, cTeam, cEmail, cName, cJust, cFlag, cNote, cActor, cUpdated, lastCol };
}
function readJustifications_(){
  _validateSheetStructure_();
  if (__READ_MEMO.justifications) return __READ_MEMO.justifications;
  const { sh, cDate,cTeam,cEmail,cName,cJust,cFlag,cNote,cActor,cUpdated } = _ensureJustColumnsAndIndices_();
  const map=new Map();
  if (!sh || sh.getLastRow()<2){
    __READ_MEMO.justifications = map;
    return map;
  }
  const lastCol=sh.getLastColumn();
  const nrows = sh.getLastRow()-1;
  const vals = nrows>0 ? sh.getRange(2,1,nrows,lastCol).getValues() : [];
  (vals||[]).forEach((r, idx)=>{
    const rowNumber = idx + 2;
    const rawDate = r[cDate-1];
    const d=parseCellDate_(rawDate);
    if (!d){
      _warn_('Justifications fila '+rowNumber+' descartada: fecha inválida -> '+rawDate);
      return;
    }
    const tUp=String(r[cTeam-1]||'').toUpperCase();
    const email=String(r[cEmail-1]||'').toLowerCase();
    const name =String(r[cName-1] || '');
    const boolLegacy = !!r[cJust-1];
    const flagCell = _canonStr_(r[cFlag-1]);
    let flag='none';
    if (flagCell==='justified' || flagCell==='justificado') flag='justified';
    else if (['bad','maladata','mala data','mala','bad data'].includes(flagCell)) flag='bad';
    else if (boolLegacy) flag='justified';
    const key = tUp + '||' + personKey_(name,email) + '||' + iso_(d);
    const note = (cNote>0 && r[cNote-1]!=null) ? String(r[cNote-1]).trim() : '';
    const actorEmail = (cActor>0 && r[cActor-1]!=null) ? String(r[cActor-1]).trim() : '';
    const updatedRaw = (cUpdated>0) ? r[cUpdated-1] : null;
    let updatedAtISO = '';
    if (updatedRaw instanceof Date && !isNaN(updatedRaw.getTime())){
      updatedAtISO = isoDateTime_(updatedRaw);
    } else if (typeof updatedRaw === 'string' && updatedRaw){
      const parsed = safeFromISO_(updatedRaw);
      if (parsed) updatedAtISO = isoDateTime_(parsed);
    }
    map.set(key, { flag, note, actorEmail, updatedAtISO });
  });
  __READ_MEMO.justifications = map;
  return map;
}

function _getJustificationsSafe_(){
  try{ return readJustifications_(); }catch(e){ __READ_MEMO.justifications=null; throw e; }
}

function resolveFlagInfo_(value){
  if (!value){
    return { flag:'none', note:'', actorEmail:'', updatedAtISO:'' };
  }
  if (typeof value === 'string'){
    return { flag: normalizeFlagInput_(value), note:'', actorEmail:'', updatedAtISO:'' };
  }
  const flagNorm = normalizeFlagInput_(value.flag);
  const note = value.note != null ? String(value.note).trim() : '';
  const actorEmail = value.actorEmail != null ? String(value.actorEmail).trim() : '';
  let updatedAtISO = value.updatedAtISO != null ? String(value.updatedAtISO).trim() : '';
  if (!updatedAtISO && value.updatedAt instanceof Date && !isNaN(value.updatedAt.getTime())){
    updatedAtISO = isoDateTime_(value.updatedAt);
  }
  return { flag: flagNorm || 'none', note, actorEmail, updatedAtISO };
}
function setFlag(team, email, name, dateISO, flag, meta){
  const { sh, cDate,cTeam,cEmail,cName,cJust,cFlag,cNote,cActor,cUpdated } = _ensureJustColumnsAndIndices_();
  if (cDate<=0 || cTeam<=0 || cEmail<=0 || cName<=0 || cJust<=0 || cFlag<=0){
    throw new Error('Justifications tiene columnas inválidas. Revisa estructura.');
  }
  const tUp=String(team||'').toUpperCase();
  const pKey=personKey_(name,email);
  const d=safeFromISO_(dateISO); if (!d) throw new Error('Fecha inválida: ' + dateISO);
  const today = dateOnly_(new Date());
  const anchor = safeFromISO_(ANCHOR_START_ISO) || today;
  if (d.getTime() < anchor.getTime() || d.getTime() > today.getTime()){
    throw new Error('Fecha fuera de rango permitido: ' + dateISO);
  }

  const metaObj = (meta && typeof meta === 'object') ? meta : {};
  const noteRaw = metaObj.note != null ? String(metaObj.note).trim() : '';
  const noteSanitized = noteRaw ? noteRaw.slice(0, 500) : '';
  const actorEmailStored = metaObj.actorEmail ? String(metaObj.actorEmail).trim() : '';
  const updatedAtDate = (metaObj.updatedAt instanceof Date && !isNaN(metaObj.updatedAt)) ? metaObj.updatedAt : new Date();
  const expectedVersion = metaObj.expectedVersion ? String(metaObj.expectedVersion).trim() : '';

  const norm = normalizeFlagInput_(flag);
  const legacyBool = (norm==='justified');
  const noteToStore = (norm==='justified') ? noteSanitized : '';

  let row=null, oldFlag='none';
  let currentVersionISO='';
  const lastCol=sh.getLastColumn();
  if (sh.getLastRow()>=2){
    const vals=sh.getRange(2,1,sh.getLastRow()-1,lastCol).getValues();
    for (let i=0;i<vals.length;i++){
      const d0=parseCellDate_(vals[i][cDate-1]);
      const t0=String(vals[i][cTeam-1]||'').toUpperCase();
      const pk0=personKey_(vals[i][cName-1], String(vals[i][cEmail-1]||'').toLowerCase());
      if (d0 && iso_(d0)===dateISO && t0===tUp && pk0===pKey){
        row=i+2;
        const rawOld=_canonStr_(vals[i][cFlag-1]);
        oldFlag = rawOld || (vals[i][cJust-1] ? 'justified' : 'none');
        if (cUpdated>0){
          const rawUpd = vals[i][cUpdated-1];
          if (rawUpd instanceof Date && !isNaN(rawUpd.getTime())){
            currentVersionISO = isoDateTime_(rawUpd);
          } else if (typeof rawUpd === 'string' && rawUpd){
            const parsed = safeFromISO_(rawUpd);
            if (parsed) currentVersionISO = isoDateTime_(parsed);
            else currentVersionISO = String(rawUpd).trim();
          }
        }
        break;
      }
    }
  }

  if (expectedVersion){
    if (!row){
      throw new Error('This record was modified by another user. Refresh and try again.');
    }
    if (currentVersionISO && expectedVersion !== currentVersionISO){
      throw new Error('This record was modified by another user. Refresh and try again.');
    }
    if (!currentVersionISO){
      // allow legacy rows without version if expectedVersion matches empty string
      if (expectedVersion !== ''){
        throw new Error('This record was modified by another user. Refresh and try again.');
      }
    }
  }

  if (row){
    sh.getRange(row, cDate).setValue(d);
    sh.getRange(row, cTeam).setValue(normalizeTeam_(team));
    sh.getRange(row, cEmail).setValue(email||'');
    sh.getRange(row, cName).setValue(name||'');
    sh.getRange(row, cJust).setValue(legacyBool);
    sh.getRange(row, cFlag).setValue(norm||'none');
    if (cNote>0) sh.getRange(row, cNote).setValue(noteToStore);
    if (cActor>0) sh.getRange(row, cActor).setValue(actorEmailStored);
    if (cUpdated>0) sh.getRange(row, cUpdated).setValue(updatedAtDate);
  } else {
    const size = Math.max(sh.getLastColumn(), cFlag, cJust, cName, cEmail, cTeam, cDate, cNote||0, cActor||0, cUpdated||0);
    const arr = new Array(size).fill('');
    arr[cDate-1]=d;
    arr[cTeam-1]=normalizeTeam_(team);
    arr[cEmail-1]=email||'';
    arr[cName-1]=name||'';
    arr[cJust-1]=legacyBool;
    arr[cFlag-1]=norm||'none';
    if (cNote>0) arr[cNote-1]=noteToStore;
    if (cActor>0) arr[cActor-1]=actorEmailStored;
    if (cUpdated>0) arr[cUpdated-1]=updatedAtDate;
    sh.appendRow(arr);
  }

  _verBump_(); // invalida caches derivadas y resetea memo
  return { oldFlag, newFlag: norm, newVersion: isoDateTime_(updatedAtDate) };
}
function setFlagAPI(team, email, name, dateISO, flag){ return setFlag(team,email,name,dateISO,flag); }

// Log/Auditoría
function ensureLogSheet_(){
  const ss=getSS_();
  let sh=ss.getSheetByName(SH_LOG);
  if (!sh){
    sh=ss.insertSheet(SH_LOG);
    sh.getRange(1,1,1,12).setValues([['Timestamp','Actor Email','Team','Email','Name','Date','Old Flag','New Flag','ClientTime','Context','Note','Updated At ISO']]);
    sh.getRange('A:A').setNumberFormat('yyyy-MM-dd hh:mm:ss');
  } else {
    const hdr=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(x=>String(x||'').trim());
    ['Timestamp','Actor Email','Team','Email','Name','Date','Old Flag','New Flag','ClientTime','Context','Note','Updated At ISO']
      .forEach(h=>{ if(!hdr.includes(h)){ sh.insertColumnAfter(sh.getLastColumn()); sh.getRange(1,sh.getLastColumn()).setValue(h); }});
  }
  return sh;
}
function logFlagChange_(e){
  const sh=ensureLogSheet_();
  sh.appendRow([
    Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'),
    e.actorEmail||'',
    normalizeTeam_(e.team||''),
    e.email||'',
    e.name||'',
    e.dateISO||'',
    e.oldFlag||'none',
    e.newFlag||'none',
    e.clientTime||'',
    e.context||'',
    e.note || '',
    e.updatedAtISO || ''
  ]);
}
function canViewerJustify_(){
  const email = String(getViewerEmail()||'').trim().toLowerCase();
  if (email){
    return { email, allowed: isAllowedJustifier_(email) };
  }
  return { email:'', allowed:false };
}
function setFlagWithAudit_(team, email, name, dateISO, flag, actorEmail, clientTime, context, note, expectedVersion){
  const hasLockService = (typeof LockService !== 'undefined' && LockService && typeof LockService.getDocumentLock === 'function');
  const lock = hasLockService ? LockService.getDocumentLock() : null;
  let locked=false;
  try{
    if (lock){
      for (let attempt=0; attempt<LOCK_MAX_ATTEMPTS; attempt++){
        try{
          lock.waitLock(LOCK_WAIT_MS);
          locked=true;
          break;
        } catch(err){
          if (attempt === LOCK_MAX_ATTEMPTS-1){
            throw new Error('System is busy. Please retry in a few seconds.');
          }
          const backoff = Math.min(5000, 250 * Math.pow(2, attempt));
          Utilities.sleep(backoff);
        }
      }
    }
    const actorTrimmed = String(actorEmail||'').trim();
    const desiredFlag = normalizeFlagInput_(flag);
    const viewerEmailRaw = String(getViewerEmail()||'').trim();
    // SECURITY: Strictly rely on the authenticated user email. Do not trust client-provided actorEmail for permission.
    if (!viewerEmailRaw) {
      throw new Error('Security: Unidentified user. Cannot authorize action.');
    }
    
    let effectiveActorEmail = viewerEmailRaw;
    const actorLower = String(effectiveActorEmail).toLowerCase();
    const allowedActor = isAllowedJustifier_(actorLower);
    
    if (desiredFlag === 'justified' && !allowedActor){
      throw new Error('You are not allowed to justify this record.');
    }
    const timestamp = new Date();
    const res=setFlag(team,email,name,dateISO,flag,{ note: note, actorEmail: effectiveActorEmail, updatedAt: timestamp, expectedVersion: expectedVersion });
    const newVersion = res.newVersion || isoDateTime_(timestamp);
    logFlagChange_({ actorEmail: effectiveActorEmail, team, email, name, dateISO, oldFlag:res.oldFlag, newFlag:res.newFlag, clientTime, context, note, updatedAtISO: newVersion });
    return { success:true, newVersion, actorEmail: effectiveActorEmail, allowed: allowedActor || desiredFlag!=='justified' };
  } catch(err){
    throw err;
  } finally {
    if (locked && lock){
      try{ lock.releaseLock(); }catch(e){}
    }
  }
}
function getViewerEmail(){ try{ return Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || ''; }catch(e){ return ''; } }
function getViewerEmailAPI(){ return getViewerEmail(); }

// //////////////////// Schedules ////////////////////
function readSchedules_(){
  _validateSheetStructure_();
  if (__READ_MEMO.schedules) return __READ_MEMO.schedules;
  const sh = getSS_().getSheetByName(SH_SCHED);
  const out = { byTeam:new Map(), byPerson:new Map() };
  if (!sh || sh.getLastRow()<2){
    __READ_MEMO.schedules = out;
    return out;
  }

  const lastCol=sh.getLastColumn();
  const hdr=sh.getRange(1,1,1,lastCol).getValues()[0].map(x=>String(x||'').trim().toLowerCase());
  const iFrom=hdr.indexOf('effective from'), iStart=hdr.indexOf('start time'), iGrace=hdr.indexOf('grace minutes'),
        iTeam=hdr.indexOf('team'), iEmail=hdr.indexOf('email');
  if (iFrom<0 || iStart<0){
    __READ_MEMO.schedules = out;
    return out;
  }

  const vals=sh.getRange(2,1,sh.getLastRow()-1,lastCol).getValues();
  vals.forEach(r=>{
    const d=parseCellDate_((iFrom>=0)? r[iFrom] : null); if (!d) return;
    const sMin=timeToMinutes_((iStart>=0)? r[iStart] : null); if (sMin==null) return;
    const grace = (iGrace>=0 && r[iGrace]!=='' && r[iGrace]!=null)? Number(r[iGrace]) : GRACE_MINUTES;
    const rule = { from:d, fromISO:iso_(d), startMin:sMin, grace:grace, threshold: sMin+grace, weeks:[] };
    const team = (iTeam>=0 && r[iTeam])? normalizeTeam_(r[iTeam]) : '';
    const email= (iEmail>=0 && r[iEmail])? String(r[iEmail]).trim().toLowerCase() : '';
    if (email){
      const key=personKey_('', email);
      if (!out.byPerson.has(key)) out.byPerson.set(key,[]);
      out.byPerson.get(key).push(rule);
    } else if (team){
      const tUp=team.toUpperCase(); if (!out.byTeam.has(tUp)) out.byTeam.set(tUp,[]);
      out.byTeam.get(tUp).push(rule);
    }
    const monday = dateOnly_(d);
    const weekISO = iso_(monday);
    if (!rule.weeks.includes(weekISO)) rule.weeks.push(weekISO);
  });
  out.byPerson.forEach(arr=>arr.sort((a,b)=>a.from-b.from));
  out.byTeam.forEach(arr=>arr.sort((a,b)=>a.from-b.from));
  __READ_MEMO.schedules = out;
  return out;
}

function _getSchedulesSafe_(){
  try{ return readSchedules_(); }catch(e){ __READ_MEMO.schedules=null; throw e; }
}

// //////////////////// WFH (recurring days-of-week exclusions) ////////////////////
// Sheet format (recommended):
// Effective From | Effective To | Team | Email | Days | Note
// - Days supports: "Mon,Wed", "Lun,Vie", "1-5", "Mon-Fri", etc. (Mon=1 .. Sun=7)
function ensureWFHSheet_(){
  const ss=getSS_();
  let sh = ss.getSheetByName(SH_WFH);
  if (!sh){
    sh = ss.insertSheet(SH_WFH);
    sh.getRange(1,1,1,6).setValues([['Effective From','Effective To','Team','Email','Days','Note']]);
  } else if (sh.getLastRow() < 1){
    sh.getRange(1,1,1,6).setValues([['Effective From','Effective To','Team','Email','Days','Note']]);
  }
  try { sh.getRange('A:B').setNumberFormat('yyyy-MM-dd'); } catch(e){}
  return sh;
}

function _dowFromToken_(token){
  const t = _canonStr_(token);
  if (!t) return null;
  if (/^\d+$/.test(t)){
    const n = Number(t);
    return (n>=1 && n<=7) ? n : null;
  }
  const map = {
    mon:1, monday:1, lun:1, lunes:1,
    tue:2, tues:2, tuesday:2, mar:2, martes:2,
    wed:3, weds:3, wednesday:3, mie:3, miercoles:3,
    thu:4, thur:4, thurs:4, thursday:4, jue:4, jueves:4,
    fri:5, friday:5, vie:5, viernes:5,
    sat:6, saturday:6, sab:6, sabado:6,
    sun:7, sunday:7, dom:7, domingo:7
  };
  return map[t] || null;
}

function _parseWFHDays_(value){
  const out = new Set();
  const raw = String(value||'').trim();
  if (!raw) return out;
  const normalized = raw.replace(/[–—]/g,'-');
  const parts = normalized.split(/[,;|]+/).map(s=>String(s||'').trim()).filter(Boolean);
  // Also accept whitespace-separated tokens within each part (e.g., "Mon Wed")
  const tokens = [];
  parts.forEach(p => tokens.push(...p.split(/\s+/).filter(Boolean)));
  tokens.forEach(tok=>{
    if (!tok) return;
    const t = String(tok).trim();
    if (!t) return;
    const tNorm = t.replace(/[–—]/g,'-');
    if (tNorm.includes('-')){
      const seg = tNorm.split('-').map(x=>String(x||'').trim()).filter(Boolean);
      if (seg.length===2){
        const a=_dowFromToken_(seg[0]);
        const b=_dowFromToken_(seg[1]);
        if (a!=null && b!=null){
          if (a<=b){
            for (let d=a; d<=b; d++) out.add(d);
          } else {
            // wrap range (e.g. Fri-Mon)
            for (let d=a; d<=7; d++) out.add(d);
            for (let d=1; d<=b; d++) out.add(d);
          }
          return;
        }
      }
    }
    const n=_dowFromToken_(tNorm);
    if (n!=null) out.add(n);
  });
  return out;
}

function readWFH_(){
  if (__READ_MEMO.wfh) return __READ_MEMO.wfh;
  const out = { byPerson:new Map(), byTeam:new Map() };
  let sh=null;
  try { sh = getSS_().getSheetByName(SH_WFH); } catch(e){ sh=null; }
  if (!sh || sh.getLastRow()<2){
    __READ_MEMO.wfh = out;
    return out;
  }
  const lastCol = Math.max(6, sh.getLastColumn());
  const hdr = sh.getRange(1,1,1,lastCol).getValues()[0].map(v=>_canonStr_(v));
  function idxOf(list){
    for (let i=0;i<hdr.length;i++){
      if (list.includes(hdr[i])) return i;
    }
    return -1;
  }
  const iFrom = idxOf(['effective from','from','start','start date','effectivefrom']);
  const iTo   = idxOf(['effective to','to','end','end date','effectiveto']);
  const iTeam = idxOf(['team','equipo']);
  const iEmail= idxOf(['email','correo','mail','e-mail']);
  const iDays = idxOf(['days','day','weekdays','days of week','dow','dias','dias semana','días','días semana']);
  const iNote = idxOf(['note','notes','status','label','reason','motivo']);
  if (iDays < 0){
    __READ_MEMO.wfh = out;
    return out;
  }
  const vals = sh.getRange(2,1,sh.getLastRow()-1,lastCol).getValues();
  vals.forEach((r)=>{
    const email = (iEmail>=0 && r[iEmail]) ? String(r[iEmail]).trim().toLowerCase() : '';
    const teamRaw = (iTeam>=0 && r[iTeam]) ? normalizeTeam_(r[iTeam]) : '';
    const teamUp = teamRaw ? String(teamRaw).toUpperCase() : '';
    if (!email && !teamUp) return;
    const daysSet = _parseWFHDays_((iDays>=0)? r[iDays] : '');
    if (!daysSet || !daysSet.size) return;
    const from = (iFrom>=0) ? parseCellDate_(r[iFrom]) : null;
    const to   = (iTo>=0) ? parseCellDate_(r[iTo]) : null;
    const note = (iNote>=0 && r[iNote]!=null) ? String(r[iNote]).trim() : '';
    const rule = {
      from: from || null,
      to: to || null,
      days: Array.from(daysSet).sort((a,b)=>a-b),
      note: note || 'WFH'
    };
    if (email){
      const pKey = personKey_('', email);
      if (!out.byPerson.has(pKey)) out.byPerson.set(pKey, []);
      out.byPerson.get(pKey).push(rule);
    } else if (teamUp){
      if (!out.byTeam.has(teamUp)) out.byTeam.set(teamUp, []);
      out.byTeam.get(teamUp).push(rule);
    }
  });
  function sortRules(arr){
    if (!Array.isArray(arr)) return;
    arr.sort((a,b)=>{
      const ta = a && a.from ? a.from.getTime() : 0;
      const tb = b && b.from ? b.from.getTime() : 0;
      return ta-tb;
    });
  }
  out.byPerson.forEach(sortRules);
  out.byTeam.forEach(sortRules);
  __READ_MEMO.wfh = out;
  return out;
}

function _getWFHSafe_(){
  try { return readWFH_(); } catch(e){ __READ_MEMO.wfh=null; throw e; }
}

function wfhNoteFor_(wfh, teamUp, pKey, dateObj){
  if (!wfh || !dateObj) return '';
  const ms = dateObj.getTime();
  const u = +Utilities.formatDate(dateObj, TZ, 'u'); // 1..7
  function match(list){
    if (!Array.isArray(list) || !list.length) return '';
    let note = '';
    for (let i=0;i<list.length;i++){
      const r = list[i];
      if (!r) continue;
      const fromMs = r.from ? r.from.getTime() : -Infinity;
      const toMs = r.to ? r.to.getTime() : Infinity;
      if (ms < fromMs || ms > toMs) continue;
      if (Array.isArray(r.days) && r.days.indexOf(u) >= 0){
        note = r.note || 'WFH';
      }
    }
    return note;
  }
  if (pKey && wfh.byPerson && wfh.byPerson.has(pKey)){
    const n = match(wfh.byPerson.get(pKey));
    if (n) return n;
  }
  if (teamUp && wfh.byTeam && wfh.byTeam.has(teamUp)){
    return match(wfh.byTeam.get(teamUp));
  }
  return '';
}

function _wfhSerializeRules_(rules){
  const arr = Array.isArray(rules) ? rules : [];
  return arr.map(r=>({
    fromISO: (r && r.from instanceof Date && !isNaN(r.from.getTime())) ? iso_(r.from) : '',
    toISO: (r && r.to instanceof Date && !isNaN(r.to.getTime())) ? iso_(r.to) : '',
    days: Array.isArray(r && r.days) ? r.days.slice() : [],
    note: (r && r.note!=null) ? String(r.note).trim() : 'WFH'
  }));
}

function setWFHRuleWithAudit_(team, email, daysText, fromISO, toISO, note){
  const access = canViewerJustify_();
  if (!access || access.allowed !== true){
    throw new Error('WFH edit not allowed · contact your manager');
  }
  const actorEmail = String(access.email || '').trim().toLowerCase();
  const teamLabel = normalizeTeam_(team);
  const tUp = String(teamLabel||'').toUpperCase();
  const emailLower = String(email||'').trim().toLowerCase();
  if (!tUp) throw new Error('Team inválido');
  if (!emailLower) throw new Error('Email requerido');

  const daysSet = _parseWFHDays_(daysText);
  const from = fromISO ? safeFromISO_(String(fromISO).trim()) : null;
  const to = toISO ? safeFromISO_(String(toISO).trim()) : null;
  if (fromISO && !from) throw new Error('Effective From inválido (usa yyyy-mm-dd)');
  if (toISO && !to) throw new Error('Effective To inválido (usa yyyy-mm-dd)');
  if (from && to && from.getTime() > to.getTime()) throw new Error('Effective From debe ser <= Effective To');

  const hasLockService = (typeof LockService !== 'undefined' && LockService && typeof LockService.getDocumentLock === 'function');
  const lock = hasLockService ? LockService.getDocumentLock() : null;
  let locked = false;
  try {
    if (lock){
      for (let attempt=0; attempt<LOCK_MAX_ATTEMPTS; attempt++){
        try { lock.waitLock(LOCK_WAIT_MS); locked=true; break; } catch(e){}
      }
    }

    const sh = ensureWFHSheet_();
    const lastCol = Math.max(6, sh.getLastColumn());
    const hdr = sh.getRange(1,1,1,lastCol).getValues()[0].map(v=>_canonStr_(v));
    function idxOf(list){
      for (let i=0;i<hdr.length;i++){
        if (list.includes(hdr[i])) return i;
      }
      return -1;
    }
    const iFrom = idxOf(['effective from','from','start','start date','effectivefrom']);
    const iTo   = idxOf(['effective to','to','end','end date','effectiveto']);
    const iTeam = idxOf(['team','equipo']);
    const iEmail= idxOf(['email','correo','mail','e-mail']);
    const iDays = idxOf(['days','day','weekdays','days of week','dow','dias','dias semana','días','días semana']);
    const iNote = idxOf(['note','notes','status','label','reason','motivo']);

    if (iTeam < 0 || iEmail < 0 || iDays < 0){
      throw new Error('WFH sheet headers inválidos. Recreate sheet with ensureWFHSheetAPI().');
    }

    const nrows = Math.max(0, sh.getLastRow()-1);
    const rows = nrows ? sh.getRange(2,1,nrows,lastCol).getValues() : [];
    const hitRows = [];
    for (let r=0; r<rows.length; r++){
      const teamCell = (iTeam>=0) ? normalizeTeam_(rows[r][iTeam]) : '';
      const emailCell = (iEmail>=0) ? String(rows[r][iEmail]||'').trim().toLowerCase() : '';
      if (!emailCell) continue;
      if (emailCell !== emailLower) continue;
      // If team column is blank, treat as match; otherwise require match
      if (teamCell && String(teamCell).toUpperCase() !== tUp) continue;
      hitRows.push(r + 2);
    }

    // Delete existing matching rows (descending)
    hitRows.sort((a,b)=>b-a).forEach(rowIdx=>{
      try { sh.deleteRow(rowIdx); } catch(e){}
    });

    let action = 'cleared';
    if (daysSet && daysSet.size){
      const noteStr = note != null ? String(note).trim() : '';
      const daysCanon = Array.from(daysSet).sort((a,b)=>a-b).join(',');
      const row = new Array(lastCol).fill('');
      if (iFrom>=0) row[iFrom] = from ? from : '';
      if (iTo>=0) row[iTo] = to ? to : '';
      if (iTeam>=0) row[iTeam] = teamLabel;
      if (iEmail>=0) row[iEmail] = emailLower;
      if (iDays>=0) row[iDays] = daysCanon; // numeric canonical 1..7 (parser accepts)
      if (iNote>=0) row[iNote] = noteStr || 'WFH';
      sh.appendRow(row);
      action = 'upserted';
    }

    _verBump_(); // invalidate caches immediately
    return {
      ok: true,
      action,
      team: teamLabel,
      email: emailLower,
      removed: hitRows.length,
      days: Array.from(daysSet).sort((a,b)=>a-b),
      fromISO: from ? iso_(from) : '',
      toISO: to ? iso_(to) : '',
      note: (note!=null ? String(note).trim() : '') || 'WFH',
      actorEmail
    };
  } finally {
    try { if (lock && locked) lock.releaseLock(); } catch(e){}
  }
}

function clearWFHRules_(opts){
  const access = canViewerJustify_();
  if (!access || access.allowed !== true){
    throw new Error('WFH edit not allowed · contact your manager');
  }
  const actorEmail = String(access.email || '').trim().toLowerCase();
  const cfg = (opts && typeof opts === 'object') ? opts : {};
  const email = cfg.email ? String(cfg.email).trim().toLowerCase() : '';
  const teamLabel = cfg.team ? normalizeTeam_(cfg.team) : '';
  const teamUp = teamLabel ? String(teamLabel).toUpperCase() : '';
  const all = cfg.all === true;

  if (!all && !email && !teamUp){
    throw new Error('Provide email, team, or all=true');
  }

  const hasLockService = (typeof LockService !== 'undefined' && LockService && typeof LockService.getDocumentLock === 'function');
  const lock = hasLockService ? LockService.getDocumentLock() : null;
  let locked = false;
  try {
    if (lock){
      for (let attempt=0; attempt<LOCK_MAX_ATTEMPTS; attempt++){
        try { lock.waitLock(LOCK_WAIT_MS); locked=true; break; } catch(e){}
      }
    }

    const sh = ensureWFHSheet_();
    const lastCol = Math.max(6, sh.getLastColumn());
    const hdr = sh.getRange(1,1,1,lastCol).getValues()[0].map(v=>_canonStr_(v));
    function idxOf(list){
      for (let i=0;i<hdr.length;i++){
        if (list.includes(hdr[i])) return i;
      }
      return -1;
    }
    const iTeam = idxOf(['team','equipo']);
    const iEmail= idxOf(['email','correo','mail','e-mail']);
    if (iTeam < 0 || iEmail < 0){
      throw new Error('WFH sheet headers inválidos. Recreate sheet with ensureWFHSheetAPI().');
    }

    const nrows = Math.max(0, sh.getLastRow()-1);
    if (!nrows){
      return { ok:true, actorEmail, action:'noop', removed:0 };
    }

    if (all){
      // Fast clear: delete all data rows
      try { sh.deleteRows(2, nrows); } catch(e){
        // fallback: clear contents
        try { sh.getRange(2,1,nrows,lastCol).clearContent(); } catch(inner){}
      }
      _verBump_();
      return { ok:true, actorEmail, action:'cleared_all', removed:nrows };
    }

    const vals = sh.getRange(2,1,nrows,lastCol).getValues();
    const hitRows = [];
    for (let r=0; r<vals.length; r++){
      const emailCell = (iEmail>=0) ? String(vals[r][iEmail]||'').trim().toLowerCase() : '';
      const teamCell = (iTeam>=0) ? normalizeTeam_(vals[r][iTeam]) : '';
      const teamCellUp = teamCell ? String(teamCell).toUpperCase() : '';
      if (email){
        if (!emailCell || emailCell !== email) continue;
        // email match; team filter optional (if provided, require match unless sheet team blank)
        if (teamUp && teamCellUp && teamCellUp !== teamUp) continue;
        hitRows.push(r+2);
      } else if (teamUp){
        if (!teamCellUp || teamCellUp !== teamUp) continue;
        hitRows.push(r+2);
      }
    }
    hitRows.sort((a,b)=>b-a).forEach(rowIdx=>{
      try { sh.deleteRow(rowIdx); } catch(e){}
    });

    if (hitRows.length){
      _verBump_();
    }
    return {
      ok:true,
      actorEmail,
      action: email ? 'cleared_email' : 'cleared_team',
      email: email || '',
      team: teamLabel || '',
      removed: hitRows.length
    };
  } finally {
    try { if (lock && locked) lock.releaseLock(); } catch(e){}
  }
}
function thresholdFor_(sched, teamUp, pKey, dateObj){
  let thr = DEFAULT_THRESHOLD_MIN;
  if (sched.byPerson.has(pKey)){
    const arr=sched.byPerson.get(pKey);
    for (let i=0;i<arr.length;i++){
      if (arr[i].from.getTime()<=dateObj.getTime()) thr=arr[i].threshold;
      if (arr[i].from.getTime()>dateObj.getTime()) break;
    }
    return thr;
  }
  if (sched.byTeam.has(teamUp)){
    const arr=sched.byTeam.get(teamUp);
    for (let i=0;i<arr.length;i++){
      if (arr[i].from.getTime()<=dateObj.getTime()) thr=arr[i].threshold;
      if (arr[i].from.getTime()>dateObj.getTime()) break;
    }
  }
  return thr;
}

// //////////////////// Índices ////////////////////
function buildIndices_(rows){
  if (__INDICES_MEMO) return __INDICES_MEMO;
  const roster=new Map(); const marks=new Map();
  rows.forEach(r=>{
    const tUp=String(r.team||'').toUpperCase();
    if (!TEAMS_UP_SET.has(tUp)) return;
    const pKey=personKey_(r.name,r.email);
    const key=tUp+'||'+pKey;
    if (!roster.has(key)) roster.set(key, { key:pKey, name:r.name, email:r.email, team:r.team, startDate:r.startDate? new Date(r.startDate) : null });
    else {
      const cur=roster.get(key);
      if (r.startDate){
        const cand=new Date(r.startDate);
        if (!cur.startDate || cand < cur.startDate) cur.startDate=cand;
      }
    }
    const mk=key+'||'+iso_(r.date);
    if (!marks.has(mk) || (r.minutes!=null && r.minutes<marks.get(mk))) marks.set(mk, r.minutes);
  });
  __INDICES_MEMO = { roster, marks };
  return __INDICES_MEMO;
}

function buildMarksIndexForRows_(rows){
  const marks = new Map();
  if (!Array.isArray(rows) || !rows.length) return marks;
  rows.forEach(r=>{
    if (!r || !r.date) return;
    const teamUp = String(r.team||'').toUpperCase();
    if (!TEAMS_UP_SET.has(teamUp)) return;
    const pKey = personKey_(r.name, r.email);
    const dateISO = iso_(r.date);
    const mk = teamUp + '||' + pKey + '||' + dateISO;
    if (r.minutes==null || isNaN(r.minutes)) return;
    const minutes = Number(r.minutes);
    if (!marks.has(mk) || minutes < marks.get(mk)) marks.set(mk, minutes);
  });
  return marks;
}

function resolveSpecial_(dateISO, teamUp, pKey, dayStatusFromEntries, overridesMaps){
  if (pKey && overridesMaps.byPerson.has(dateISO)){ const mp=overridesMaps.byPerson.get(dateISO); if (mp.has(pKey)) return mp.get(pKey); }
  if (teamUp && overridesMaps.byTeam.has(dateISO)){ const mt=overridesMaps.byTeam.get(dateISO); if (mt.has(teamUp)) return mt.get(teamUp); }
  if (overridesMaps.global.has(dateISO)) return overridesMaps.global.get(dateISO);
  if (dayStatusFromEntries && dayStatusFromEntries.has(dateISO)) return dayStatusFromEntries.get(dateISO);
  return null;
}

// Para el SELECTOR DE SEMANAS seguimos extendiendo a viernes actual (UI)
// Pero los cálculos cortan a la última fecha real con datos (ver más abajo).
function computeLastDate_(rows, over, sched){
  const anchor = safeFromISO_(ANCHOR_START_ISO);
  let last = anchor? anchor.getTime() : (new Date()).getTime();
  if (rows.length) last=Math.max(last, rows.reduce((a,r)=>Math.max(a,r.date.getTime()), last));
  const all=new Set([
    ...Array.from(over.global.keys()),
    ...Array.from(over.byTeam.keys()),
    ...Array.from(over.byPerson.keys())
  ]);
  if (all.size){
    const mx=[...all].map(k=>{ const d=safeFromISO_(k); return d?d.getTime():0; }).reduce((a,b)=>Math.max(a,b), last);
    last=Math.max(last,mx);
  }
  sched.byTeam.forEach(arr=>arr.forEach(r=>{ last=Math.max(last, r.from.getTime()); }));
  sched.byPerson.forEach(arr=>arr.forEach(r=>{ last=Math.max(last, r.from.getTime()); }));

  // Extiende a viernes de la semana actual para el selector
  const now = dateOnly_(new Date());
  const wd  = +Utilities.formatDate(now, TZ, 'u'); // 1..7
  const mon = addDays_(now, -(wd-1));
  const fri = addDays_(mon, 4);
  last = Math.max(last, fri.getTime());

  return new Date(last);
}
function rangeMonToFri_(start){ return [0,1,2,3,4].map(n=>addDays_(start,n)); }

// //////////////////// Semanas ////////////////////
function _isMondayISO_(startISO){
  const d = safeFromISO_(startISO);
  if (!d) return false;
  const u = +Utilities.formatDate(d, TZ, 'u'); // 1..7
  return u === 1;
}

function computeWeeks_(){
  const key=_ckey_('weeks');
  const cached=_cget_(key);
  // Guardrail: if an old cache exists with non-Monday week starts, ignore it.
  if (Array.isArray(cached) && cached.length){
    const first = cached[0];
    const startISO = (first && typeof first === 'object') ? String(first.startISO||'') : String(first||'');
    if (_isMondayISO_(startISO)) return cached;
  }

  const base=_getEntriesSafe_(); const over=_getOverridesSafe_(); const sched=_getSchedulesSafe_();
  const anchorRaw=safeFromISO_(ANCHOR_START_ISO) || dateOnly_(new Date());
  const anchor=dateOnly_(anchorRaw);
  const last=computeLastDate_(base.rows, over, sched);

  // Weeks MUST start on Monday to avoid showing Sat/Sun (and accidental weekend absences).
  const u = +Utilities.formatDate(anchor, TZ, 'u'); // 1..7
  const deltaToMonday = (8 - u) % 7; // Monday=1 -> 0, Tue=2 -> 6, Sat=6 -> 2, Sun=7 -> 1
  const firstMonday = addDays_(anchor, deltaToMonday);

  const weeks=[]; let start=firstMonday;
  while (start.getTime()<=last.getTime()){
    const end=addDays_(start,4);
    weeks.push({ startISO: iso_(start), endISO: iso_(end), label: Utilities.formatDate(start,TZ,'MMM d') + ' – ' + Utilities.formatDate(end,TZ,'MMM d, yyyy') });
    start=addDays_(start,7);
  }
  _cput_(key,weeks,TTL.weeks);
  return weeks;
}

function normalizeWeekISO_(sISO){
  const d=safeFromISO_(sISO);
  if (d){
    // Normalize any date to the Monday of its week (Mon–Fri view).
    const u = +Utilities.formatDate(d, TZ, 'u'); // 1..7
    const monday = addDays_(d, -(u-1));
    return iso_(monday);
  }
  const w=computeWeeks_();
  return w.length? w[w.length-1].startISO : (safeFromISO_(ANCHOR_START_ISO)? iso_(safeFromISO_(ANCHOR_START_ISO)) : iso_(new Date()));
}

// FIX: cálculos Persona/mes cortan a última fecha con datos reales
function computeLastDateAndStart_(rows, overrides, sched, startDate){
  const startAnchor = startDate ? startDate : (safeFromISO_(ANCHOR_START_ISO) || dateOnly_(new Date()));
  let lastDate = null;
  if (rows && rows.length){
    const mx = rows.reduce((m, r) => Math.max(m, r.date ? r.date.getTime() : m), 0);
    lastDate = new Date(mx);
  } else {
    lastDate = addDays_(startAnchor, -1); // evita ausencias fantasma
  }
  return { lastDate, startAnchor };
}

function computeWeekTeam_(startISO){
  startISO=normalizeWeekISO_(startISO);
  const key=_ckey_('weekData', startISO); const cached=_cget_(key); if (cached) return cached;

  const weekDays=rangeMonToFri_(safeFromISO_(startISO));
  const weekStart = weekDays[0];
  const weekEnd = weekDays[weekDays.length-1];
  const weekEndISO = iso_(weekEnd);

  const cacheKeyEntries = _ckey_('entries');
  const slice = readEntriesWindow_(startISO, weekEndISO, { includeRoster:true });
  const overrides=_getOverridesSafe_();
  const flags=_getJustificationsSafe_();
  const sched=_getSchedulesSafe_();
  const wfh=_getWFHSafe_();
  const dayStatusMap = slice.dayStatusMap || new Map();
  let roster = slice && slice.roster ? slice.roster : null;
  if (!roster || !roster.size){
    const rosterCached = _readRosterCache_(cacheKeyEntries);
    if (rosterCached && rosterCached.size) roster = rosterCached;
  }
  if (!roster || !roster.size){
    const full = readEntries_();
    const indices = buildIndices_(full.rows);
    roster = indices.roster;
  }
  const marks = buildMarksIndexForRows_(slice.rows || []);
  const rosterByPersonKey = new Map();
  roster.forEach(detail => { rosterByPersonKey.set(personKey_(detail.name, detail.email), detail); });

  // Última fecha real con datos para NO marcar ausencias futuras
  const manifest = (slice && slice.manifest) ? slice.manifest : _cget_(cacheKeyEntries + '::manifest');
  const dataLast = manifest && manifest.maxDateISO ? safeFromISO_(manifest.maxDateISO) : null;
  const byTeam={}; const specialsTeam={}; const schedulesTeam={};
  TEAMS_ALLOWED.forEach(t=>{ byTeam[t]=[]; specialsTeam[t]=[]; schedulesTeam[t]=[]; });
  const infobars=[]; const infobarSet=new Set();
  function pushInfobar(text){ if (!text) return; if (!infobarSet.has(text)){ infobarSet.add(text); infobars.push(text); } }

  // specials chips
  TEAMS_ALLOWED.forEach(team=>{
    const tUp=team.toUpperCase();
    weekDays.forEach(d=>{
      const dISO=iso_(d);
      const st=resolveSpecial_(dISO,tUp,null,dayStatusMap,overrides);
      if (st) specialsTeam[team].push({ date:dISO, status:String(st) });
    });
  });

  // schedule chips
  TEAMS_ALLOWED.forEach(team=>{
    const tUp=team.toUpperCase();
    const arr=sched.byTeam.get(tUp)||[];
    arr.forEach(r=>{
      const isoR=iso_(r.from);
      if (isoR>=startISO && isoR<=iso_(weekDays[4])){
        const timeLabel = minutesToHHMM_(r.startMin);
        schedulesTeam[team].push({ date: isoR, status: `Horario equipo ${timeLabel} (+${r.grace})` });
        const msg = `${Utilities.formatDate(r.from, TZ, 'MMM d')} · ${team}: nuevo horario ${timeLabel} (+${r.grace} min)`;
        pushInfobar(msg);
      }
    });
  });

  // schedule chips por persona dentro de la semana seleccionada
  sched.byPerson.forEach((rules, pKey)=>{
    const detail = rosterByPersonKey.get(pKey);
    if (!detail) return;
    const teamLabel = normalizeTeam_(detail.team) || detail.team;
    if (!teamLabel) return;
    const teamOut = TEAMS_ALLOWED.find(t=>t.toUpperCase() === String(teamLabel).toUpperCase());
    if (!teamOut) return;
    rules.forEach(rule=>{
      const timeLabel = minutesToHHMM_(rule.startMin);
      const statusTxt = `${detail.name || detail.email}: ${timeLabel} (+${rule.grace})`;
      if (rule.weeks && rule.weeks.includes(startISO)){
        schedulesTeam[teamOut].push({ date: rule.fromISO, status: `Schedule ${statusTxt}` });
        const msg = `${Utilities.formatDate(rule.from, TZ, 'MMM d')} · ${statusTxt}`;
        pushInfobar(msg);
      }
    });
  });

  // late/absent por equipo
  roster.forEach(p=>{
    const teamLabel=normalizeTeam_(p.team); const tUp=teamLabel.toUpperCase();
    weekDays.forEach(d=>{
      if (dataLast && d.getTime() > dataLast.getTime()) return; // <<< NO marcar días sin data
      const dISO=iso_(d);
      const pKey=personKey_(p.name,p.email);
      const spec=resolveSpecial_(dISO,tUp,pKey,dayStatusMap,overrides);
      if (spec) return;
      const wfhNote = wfhNoteFor_(wfh, tUp, pKey, d);
      if (wfhNote) return;
      if (p.startDate && p.startDate > d) return;

      const mk=tUp+'||'+pKey+'||'+dISO;
      const minutes = marks.has(mk)? marks.get(mk) : null;
      const thr = thresholdFor_(sched, tUp, pKey, d);
      const flagInfo = resolveFlagInfo_(flags.get(mk));
      const flag = flagInfo.flag;

      if (minutes==null){
        byTeam[teamLabel].push({ date:dISO, name:p.name, email:p.email, status:'Absent', arrival:'—', flag, flagDetail: flagInfo });
      } else if (minutes > thr){
        byTeam[teamLabel].push({ date:dISO, name:p.name, email:p.email, status:'Late', arrival:minutesToHHMMSS_(minutes), flag, flagDetail: flagInfo });
      }
    });
  });

  TEAMS_ALLOWED.forEach(t=>{
    byTeam[t].sort((a,b)=> a.date<b.date? -1 : a.date>b.date? 1 : a.name.localeCompare(b.name));
  });

  const out={ meta:getMeta(), startISO, endISO: weekEndISO, teams:byTeam, specialsTeam, schedulesTeam, infobars, sheetUrl:getSheetUrl_() };
  _cput_(key,out,TTL.weekData);
  return out;
}

// //////////////////// Persona ////////////////////
function emptyMetrics_(){
  return { expected:0,present:0,ontime:0,late:0,absent:0, attendance_pct:null,compliance_pct:null,total_pct:null, excludedDays:[], sinceISO:null, toISO:null, justifiedLate:0 };
}

function computePersonOverall_(teamLabel, person, rows, dayStatusMap, overrides, flagMap, marks, sched, wfh){
  const tUp=teamLabel.toUpperCase();
  const { lastDate, startAnchor }=computeLastDateAndStart_(rows, overrides, sched, person.startDate);

  let expected=0, present=0, ontime=0, late=0, justifiedLate=0;
  const excludedDays=[];

  let d=dateOnly_(startAnchor);
  const pKey=personKey_(person.name, person.email);
  while(d.getTime()<=lastDate.getTime()){
    if (isMonToFri_(d)){
      const dISO=iso_(d);
      const spec=resolveSpecial_(dISO, tUp, pKey, dayStatusMap, overrides);
      if (spec){
        excludedDays.push({ date:dISO, label:String(spec), kind:'special' });
      } else {
        const wfhNote = wfhNoteFor_(wfh, tUp, pKey, d);
        if (wfhNote){
          excludedDays.push({ date:dISO, label:String(wfhNote), kind:'wfh' });
          d=addDays_(d,1);
          continue;
        }
        const mk=tUp+'||'+pKey+'||'+dISO;
        const minutes = marks.has(mk)? marks.get(mk) : null;
        const flag = resolveFlagInfo_(flagMap.get(mk)).flag;
        const thr = thresholdFor_(sched, tUp, pKey, d);

        if (minutes==null){
          if (flag==='bad') excludedDays.push({ date:dISO, label:'Bad Data', kind:'bad' });
          else if (flag==='justified') excludedDays.push({ date:dISO, label:'Justificado', kind:'justified' });
          else expected++;
        } else {
          if (flag==='bad'){
            excludedDays.push({ date:dISO, label:'Bad Data', kind:'bad' });
          } else {
            expected++; present++;
            if (minutes > thr){
              if (flag==='justified') justifiedLate++;
              else late++;
            } else {
              ontime++;
            }
          }
        }
      }
    }
    d=addDays_(d,1);
  }
  const denomComp = Math.max(0, present - justifiedLate);
  const pct=(num,den)=> den>0 ? Math.round((num/den)*1000)/10 : null;
  const attendance_pct=pct(present,expected);
  const compliance_pct=pct(ontime,denomComp);
  const total_pct = (attendance_pct!=null && compliance_pct!=null) ? Math.round((attendance_pct*compliance_pct)/100*10)/10 : null;
  const absent = expected - present;
  return { expected,present,ontime,late,absent, attendance_pct,compliance_pct,total_pct, sinceISO:iso_(startAnchor), toISO:iso_(lastDate), excludedDays, justifiedLate };
}

function computePersonMonthly_(teamLabel, person, rows, dayStatusMap, overrides, flagMap, marks, sched, wfh){
  const tUp=teamLabel.toUpperCase();
  const { lastDate, startAnchor }=computeLastDateAndStart_(rows, overrides, sched, person.startDate);
  const agg = new Map(); // 'YYYY-MM' -> accumulator

  function bucket(ym){
    if (!agg.has(ym)) agg.set(ym, { expected:0,present:0,ontime:0,late:0,absent:0,justifiedLate:0 });
    return agg.get(ym);
  }

  let d=dateOnly_(startAnchor);
  const pKey=personKey_(person.name, person.email);
  while(d.getTime()<=lastDate.getTime()){
    if (isMonToFri_(d)){
      const dISO=iso_(d);
      const ymKey=ym_(d);
      const b=bucket(ymKey);
      const spec=resolveSpecial_(dISO, tUp, pKey, dayStatusMap, overrides);
      if (!spec){
        const wfhNote = wfhNoteFor_(wfh, tUp, pKey, d);
        if (wfhNote){
          d=addDays_(d,1);
          continue;
        }
        const mk=tUp+'||'+pKey+'||'+dISO;
        const minutes = marks.has(mk)? marks.get(mk) : null;
        const flag = resolveFlagInfo_(flagMap.get(mk)).flag;
        const thr = thresholdFor_(sched, tUp, pKey, d);

        if (minutes==null){
          if (flag==='bad'){ /* excluido */ }
          else if (flag==='justified'){ /* excluido */ }
          else { b.expected++; b.absent++; }
        } else {
          if (flag==='bad'){ /* excluido */ }
          else {
            b.expected++; b.present++;
            if (minutes > thr){
              if (flag==='justified') b.justifiedLate++;
              else b.late++;
            } else {
              b.ontime++;
            }
          }
        }
      }
    }
    d=addDays_(d,1);
  }

  const out=[];
  agg.forEach((v, k)=>{
    const denomComp=Math.max(0, v.present - v.justifiedLate);
    const pct=(num,den)=> den>0 ? Math.round((num/den)*1000)/10 : null;
    const attendance_pct=pct(v.present, v.expected);
    const compliance_pct=pct(v.ontime, denomComp);
    const total_pct = (attendance_pct!=null && compliance_pct!=null) ? Math.round((attendance_pct*compliance_pct)/100*10)/10 : null;
    out.push({ month:k, attendance_pct, compliance_pct, total_pct, expected:v.expected, present:v.present, ontime:v.ontime, late:v.late, absent:v.absent, justifiedLate:v.justifiedLate });
  });
  out.sort((a,b)=> a.month<b.month? -1 : a.month>b.month? 1 : 0);
  return out;
}

function computePersonAll_(team, personKeyOrEmail){
  const teamLabel=normalizeTeam_(team);
  const tUp=teamLabel.toUpperCase();
  const key=_ckey_('personAll', tUp, String(personKeyOrEmail).toLowerCase());
  const hit=_cget_(key);
  if (hit && hit.meta && hit.person && Array.isArray(hit.rows)) return hit;

  const base=_getEntriesSafe_();
  const overrides=_getOverridesSafe_();
  const flagMap=_getJustificationsSafe_();
  const sched=_getSchedulesSafe_();                // ← único sched en toda la función
  const wfh=_getWFHSafe_();
  const { roster, marks }=buildIndices_(base.rows);

  const targetKey=tUp+'||'+String(personKeyOrEmail).toLowerCase();
  const person=roster.get(targetKey);
  if (!person){
    _warn_('Persona no encontrada: ' + teamLabel + ' -> ' + personKeyOrEmail);
    const outNon={ meta:getMeta(), period:'all', rows:[], metricsAll:emptyMetrics_(), metricsMonths:[], person:null, sheetUrl:getSheetUrl_(), scheduleChips:[], wfhPersonRules:[], wfhTeamRules:[], error:'Person not found in roster' };
    _cput_(key,outNon,TTL.personAll);
    return outNon;
  }

  const { lastDate, startAnchor }=computeLastDateAndStart_(base.rows, overrides, sched, person.startDate);
  const outRows=[]; const pKey=personKey_(person.name, person.email);

  let d=dateOnly_(startAnchor);
  while(d.getTime()<=lastDate.getTime()){
    if (isMonToFri_(d)){
      const dISO=iso_(d);
      const spec=resolveSpecial_(dISO, tUp, pKey, base.dayStatusMap, overrides);
      const mk=tUp+'||'+pKey+'||'+dISO;
      const minutes = marks.has(mk)? marks.get(mk) : null;
      const thr = thresholdFor_(sched, tUp, pKey, d);
      const flagInfo = resolveFlagInfo_(flagMap.get(mk));
      const flag = flagInfo.flag;

      if (spec){
        outRows.push({ date:dISO, name:person.name, email:person.email, status:'Special', arrival:'—', flag:'none', note:String(spec), flagDetail:null });
      } else {
        const wfhNote = wfhNoteFor_(wfh, tUp, pKey, d);
        if (wfhNote){
          outRows.push({ date:dISO, name:person.name, email:person.email, status:'Special', arrival:'—', flag:'none', note:String(wfhNote), flagDetail:null });
        } else if (minutes==null){
          if (flag==='bad'){
            outRows.push({ date:dISO, name:person.name, email:person.email, status:'ExcludedBad', arrival:'—', flag:'bad', note:'Bad Data', flagDetail: flagInfo });
          } else if (flag==='justified'){
            outRows.push({ date:dISO, name:person.name, email:person.email, status:'ExcludedJustified', arrival:'—', flag:'justified', note:'Justificado', flagDetail: flagInfo });
          } else {
            outRows.push({ date:dISO, name:person.name, email:person.email, status:'Absent', arrival:'—', flag, flagDetail: flagInfo });
          }
        } else {
          if (flag==='bad'){
            outRows.push({ date:dISO, name:person.name, email:person.email, status:'ExcludedBad', arrival:minutesToHHMMSS_(minutes), flag:'bad', note:'Bad Data', flagDetail: flagInfo });
          } else if (minutes > thr){
            const st = (flag==='justified') ? 'LateJustified' : 'Late';
            outRows.push({ date:dISO, name:person.name, email:person.email, status:st, arrival:minutesToHHMMSS_(minutes), flag, flagDetail: flagInfo });
          } else {
            outRows.push({ date:dISO, name:person.name, email:person.email, status:'OnTime', arrival:minutesToHHMMSS_(minutes), flag, flagDetail: flagInfo });
          }
        }
      }
    }
    d=addDays_(d,1);
  }

  // Orden descendente (más reciente primero)
  outRows.sort((a,b)=> a.date<b.date? 1 : a.date>b.date? -1 : 0);

  // Chips de horario — reutiliza 'sched' (no se redeclara)
  const scheduleChips=[];
  if (sched.byPerson.has(pKey)){
    sched.byPerson.get(pKey).forEach(r=> scheduleChips.push({ date:r.fromISO, status:`${minutesToHHMM_(r.startMin)} (+${r.grace})` }));
  }
  if (sched.byTeam.has(tUp)){
    sched.byTeam.get(tUp).forEach(r=> scheduleChips.push({ date:r.fromISO, status:`Team schedule ${minutesToHHMM_(r.startMin)} (+${r.grace})` }));
  }

  // WFH rules (for UI display/edit)
  const wfhPersonRules = (wfh && wfh.byPerson && wfh.byPerson.has(pKey)) ? _wfhSerializeRules_(wfh.byPerson.get(pKey)) : [];
  const wfhTeamRules   = (wfh && wfh.byTeam && wfh.byTeam.has(tUp)) ? _wfhSerializeRules_(wfh.byTeam.get(tUp)) : [];

  // Usa el mismo 'sched' para métricas
  const metricsAll   = computePersonOverall_(teamLabel, person, base.rows, base.dayStatusMap, overrides, flagMap, marks, sched, wfh);
  const metricsMonths= computePersonMonthly_(teamLabel, person, base.rows, base.dayStatusMap, overrides, flagMap, marks, sched, wfh);

  const out={ meta:getMeta(), period:'all', rows:outRows, metricsAll, metricsMonths, person:{ name:person.name, email:person.email, team:teamLabel }, sheetUrl:getSheetUrl_(), scheduleChips, wfhPersonRules, wfhTeamRules };
  _cput_(key,out,TTL.personAll);
  return out;
}

// //////////////////// Trimestres ////////////////////
// Definición de Qs: Q1 Feb–Abr, Q2 May–Jul, Q3 Ago–Oct, Q4 Nov–Ene
const Q_ANCHOR_ISO = '2025-02-01'; // inicio de Q1 del ciclo actual
const QUARTER_CYCLE = [
  { name:'Q1', months:[2,3,4],  span:'Feb–Abr' },
  { name:'Q2', months:[5,6,7],  span:'May–Jul' },
  { name:'Q3', months:[8,9,10], span:'Ago–Oct' },
  { name:'Q4', months:[11,12,1],span:'Nov–Ene' }
];
// Política: esperado comienza desde fecha de inicio de la persona dentro del Q
const QUARTER_EXPECT_FROM_START = true;
// Elegibilidad mínima para mostrar % en un Q (evita KPIs con 2-3 días)
const MIN_DAYS_Q = 10;

function addMonths_(dateObj, n){
  const d = new Date(dateObj.getTime());
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  return dateOnly_(d);
}
function _anchorQ1_(){ return safeFromISO_(Q_ANCHOR_ISO) || new Date((new Date()).getFullYear(), 1, 1); }
// Ventana trimestral que contiene d (3 meses a partir del ancla, rodando)
function quarterWindowForDate_(d){
  const anchor = _anchorQ1_();
  let start = dateOnly_(anchor);
  let k = 0;
  while (addMonths_(start, 3).getTime() <= d.getTime()){
    start = addMonths_(start, 3);
    k++;
  }
  const endExclusive = addMonths_(start, 3);
  const end = addDays_(endExclusive, -1);
  const qi = (k % 4 + 4) % 4;
  const meta = QUARTER_CYCLE[qi] || QUARTER_CYCLE[0];
  return { name: meta.name, index: qi, span: meta.span, start, end, startISO: iso_(start), endISO: iso_(end) };
}
// Lista de trimestres desde el ancla hasta última fecha con datos reales
function getQuarterList(){
  const key = _ckey_('quarterList');
  const hit = _cget_(key);
  if (Array.isArray(hit) && hit.length) return hit;

  const base = _getEntriesSafe_();
  const rows = base.rows || [];
  if (!rows.length){
    const q0 = quarterWindowForDate_(dateOnly_(new Date()));
    const out0 = [{ name:q0.name, startISO:q0.startISO, endISO:q0.endISO, label:`${q0.name} ${q0.span} ${Utilities.formatDate(q0.end, TZ, 'yyyy')}` }];
    _cput_(key, out0, TTL.quarterList);
    return out0;
  }
  const lastDate = new Date(rows.reduce((mx, r)=> Math.max(mx, r.date.getTime()), 0));
  let cur = _anchorQ1_();
  const out = [];
  while (cur.getTime() <= lastDate.getTime()){
    const q = quarterWindowForDate_(cur);
    out.push({ name:q.name, startISO:q.startISO, endISO:q.endISO, label:`${q.name} ${q.span} ${Utilities.formatDate(q.end, TZ, 'yyyy')}` });
    cur = addMonths_(cur, 3);
  }
  _cput_(key, out, TTL.quarterList);
  return out;
}
// Cálculo trimestral por persona
function computePersonQuarterly_(teamLabel, person, rows, dayStatusMap, overrides, flagMap, marks, sched, wfh){
  const tUp = teamLabel.toUpperCase();
  const { lastDate, startAnchor } = computeLastDateAndStart_(rows, overrides, sched, person.startDate);
  const agg = new Map(); // key=startISO -> acc

  const cycleStart = QUARTER_EXPECT_FROM_START ? (person.startDate || startAnchor) : (safeFromISO_(ANCHOR_START_ISO) || startAnchor);
  let d = dateOnly_(cycleStart);
  while (d.getTime() <= lastDate.getTime()){
    if (isMonToFri_(d)){
      const q = quarterWindowForDate_(d);
      if (!agg.has(q.startISO)) agg.set(q.startISO, { name:q.name, startISO:q.startISO, endISO:q.endISO, span:q.span, expected:0,present:0,ontime:0,late:0,absent:0,justifiedLate:0 });
      const b = agg.get(q.startISO);

      const dISO = iso_(d);
      const pKey = personKey_(person.name, person.email);
      const spec = resolveSpecial_(dISO, tUp, pKey, dayStatusMap, overrides);
      if (!spec){
        const wfhNote = wfhNoteFor_(wfh, tUp, pKey, d);
        if (wfhNote){
          d = addDays_(d, 1);
          continue;
        }
        const mk = tUp + '||' + pKey + '||' + dISO;
        const minutes = marks.has(mk)? marks.get(mk) : null;
        const flag = resolveFlagInfo_(flagMap.get(mk)).flag;
        const thr = thresholdFor_(sched, tUp, pKey, d);

        if (minutes==null){
          if (flag==='bad'){ /* excluido */ }
          else if (flag==='justified'){ /* excluido */ }
          else { b.expected++; b.absent++; }
        } else {
          if (flag==='bad'){ /* excluido */ }
          else {
            b.expected++; b.present++;
            if (minutes > thr){
              if (flag==='justified') b.justifiedLate++;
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
  agg.forEach((v, k)=>{
    const denom = Math.max(0, v.present - v.justifiedLate);
    const pct = (n, d)=> d>0 ? Math.round((n/d)*1000)/10 : null;
    const attendance_pct = v.expected >= MIN_DAYS_Q ? pct(v.present, v.expected) : null;
    const compliance_pct = v.expected >= MIN_DAYS_Q ? pct(v.ontime, denom) : null;
    const total_pct = (attendance_pct!=null && compliance_pct!=null) ? Math.round((attendance_pct*compliance_pct)/100*10)/10 : null;
    out.push({ quarter:v.name, startISO:k, endISO:agg.get(k).endISO, span:agg.get(k).span, expected:v.expected, present:v.present, ontime:v.ontime, late:v.late, absent:v.absent, justifiedLate:v.justifiedLate, attendance_pct, compliance_pct, total_pct });
  });
  out.sort((a,b)=> a.startISO<b.startISO? -1 : a.startISO>b.startISO? 1 : 0);
  return out;
}
function getPersonQuarterly(team, personKeyOrEmail){
  const teamLabel = normalizeTeam_(team);
  const tUp = teamLabel.toUpperCase();

  const base = _getEntriesSafe_();
  const overrides = _getOverridesSafe_();
  const flagMap = _getJustificationsSafe_();
  const sched = _getSchedulesSafe_();
  const wfh = _getWFHSafe_();
  const { roster, marks } = buildIndices_(base.rows);

  const targetKey = tUp + '||' + String(personKeyOrEmail).toLowerCase();
  const person = roster.get(targetKey);
  if (!person){
    return { meta:getMeta(), person:null, quarters:[], sheetUrl:getSheetUrl_() };
  }
  const quarters = computePersonQuarterly_(teamLabel, person, base.rows, base.dayStatusMap, overrides, flagMap, marks, sched, wfh);
  return { meta:getMeta(), person:{ name:person.name, email:person.email, team:teamLabel }, quarters, sheetUrl:getSheetUrl_() };
}
// Resumen trimestral por equipo (con bugfix en total_pct)
function getTeamQuarterSummary(team, quarterStartISO){
  const teamLabel = normalizeTeam_(team);
  const tUp = teamLabel.toUpperCase();
  const qs = safeFromISO_(quarterStartISO);
  if (!qs) throw new Error('quarterStartISO inválido');
  const qwin = quarterWindowForDate_(qs);

  const cacheKey = _ckey_('quarterTeam', tUp, qwin.startISO);
  const cached = _cget_(cacheKey);
  if (cached && cached.quarter && Array.isArray(cached.people)) return cached;

  const base = _getEntriesSafe_();
  const overrides = _getOverridesSafe_();
  const flagMap = _getJustificationsSafe_();
  const sched = _getSchedulesSafe_();
  const wfh = _getWFHSafe_();
  const { roster, marks } = buildIndices_(base.rows);

  const rows = base.rows || [];
  const dataLast = rows.length ? new Date(rows.reduce((mx,r)=>Math.max(mx, r.date.getTime()), 0)) : addDays_(qs, -1);
  const qEnd = new Date(Math.min(qwin.end.getTime(), dataLast.getTime()));

  const people = [];
  roster.forEach(p => {
    if (String(p.team||'').toUpperCase() !== tUp) return;
    let startP = QUARTER_EXPECT_FROM_START ? (p.startDate || qs) : qs;
    if (startP.getTime() > qEnd.getTime()) return; // sin intersección
    let d = dateOnly_(startP.getTime() < qs.getTime() ? qs : startP);
    let A = { expected:0,present:0,ontime:0,late:0,absent:0, justifiedLate:0 };
    const pKey = personKey_(p.name, p.email);
    while (d.getTime() <= qEnd.getTime()){
      if (isMonToFri_(d)){
        const dISO = iso_(d);
        const spec = resolveSpecial_(dISO, tUp, pKey, base.dayStatusMap, overrides);
        if (!spec){
          const wfhNote = wfhNoteFor_(wfh, tUp, pKey, d);
          if (wfhNote){
            d = addDays_(d,1);
            continue;
          }
          const mk = tUp+'||'+pKey+'||'+dISO;
          const minutes = marks.has(mk)? marks.get(mk) : null;
        const flag = resolveFlagInfo_(flagMap.get(mk)).flag;
          const thr = thresholdFor_(sched, tUp, pKey, d);
          if (minutes==null){
            if (flag==='bad'){ /* excluido */ }
            else if (flag==='justified'){ /* excluido */ }
            else { A.expected++; A.absent++; }
          } else {
            if (flag==='bad'){ /* excluido */ }
            else { A.expected++; A.present++; if (minutes>thr){ if (flag==='justified') A.justifiedLate++; else A.late++; } else { A.ontime++; } }
          }
        }
      }
      d = addDays_(d,1);
    }
    const denom = Math.max(0, A.present - A.justifiedLate);
    const pct = (n,d)=> d>0 ? Math.round((n/d)*1000)/10 : null;
    const attendance_pct = A.expected >= MIN_DAYS_Q ? pct(A.present, A.expected) : null;
    const compliance_pct = A.expected >= MIN_DAYS_Q ? pct(A.ontime, denom) : null;
    const total_pct = (attendance_pct!=null && compliance_pct!=null) ? Math.round((attendance_pct*compliance_pct)/100*10)/10 : null;
    people.push({ name:p.name, email:p.email, expected:A.expected, present:A.present, ontime:A.ontime, late:A.late, absent:A.absent, justifiedLate:A.justifiedLate, attendance_pct, compliance_pct, total_pct });
  });

  // Agregados del equipo (bugfix aplicado)
  const sum = people.reduce((s,x)=>({
    expected:s.expected+x.expected,
    present:s.present+x.present,
    ontime:s.ontime+x.ontime,
    late:s.late+x.late,
    absent:s.absent+x.absent,
    justifiedLate:s.justifiedLate+x.justifiedLate
  }), { expected:0,present:0,ontime:0,late:0,absent:0,justifiedLate:0 });

  const denomT = Math.max(0, sum.present - sum.justifiedLate);
  const pct = (n,d)=> d>0 ? Math.round((n/d)*1000)/10 : null;
  const attendance_pct = sum.expected >= MIN_DAYS_Q ? pct(sum.present, sum.expected) : null;
  const compliance_pct = sum.expected >= MIN_DAYS_Q ? pct(sum.ontime, denomT) : null;
  const total_pct = (attendance_pct!=null && compliance_pct!=null) ? Math.round((attendance_pct*compliance_pct)/100*10)/10 : null;

  // Orden por Total desc (nulos al final)
  people.sort((a,b)=>{
    const ta=(a.total_pct==null?-1:a.total_pct), tb=(b.total_pct==null?-1:b.total_pct);
    if (ta<tb) return 1; if (ta>tb) return -1; return a.name.localeCompare(b.name);
  });

  const out = {
    meta:getMeta(),
    team:teamLabel,
    quarter:{ name:qwin.name, startISO:qwin.startISO, endISO:qwin.endISO, label:`${qwin.name} ${qwin.span} ${Utilities.formatDate(qwin.end, TZ, 'yyyy')}` },
    people,
    aggregate:{ expected:sum.expected, present:sum.present, ontime:sum.ontime, late:sum.late, absent:sum.absent, justifiedLate:sum.justifiedLate, attendance_pct, compliance_pct, total_pct },
    sheetUrl:getSheetUrl_()
  };
  _cput_(cacheKey, out, TTL.quarterTeam);
  return out;
}

// ------------ NUEVO: bootstraps (reduce round-trips en UI) ------------
function getPersonBootstrap_(team, personKeyOrEmail){
  const teamLabel = normalizeTeam_(team);
  const roster = getTeamRoster(teamLabel) || [];
  let key = String(personKeyOrEmail || '').trim().toLowerCase();
  if (key && roster.length){
    // Acepta tanto personKey como email
    const m = roster.find(p => String(p.key||'').toLowerCase()===key || String(p.email||'').toLowerCase()===key);
    if (m && m.key) key = String(m.key).toLowerCase();
  }
  if (!key && roster.length && roster[0] && roster[0].key){
    key = String(roster[0].key).toLowerCase();
  }
  const person = key ? computePersonAll_(teamLabel, key) : { meta:getMeta(), period:'all', rows:[], metricsAll:emptyMetrics_(), metricsMonths:[], person:null, sheetUrl:getSheetUrl_(), scheduleChips:[], error:'No roster/person selected' };
  return { team: teamLabel, roster, selectedKey: key || '', person };
}

function getQuarterBootstrap_(team, quarterStartISO){
  const teamLabel = normalizeTeam_(team);
  const quarters = getQuarterList() || [];
  const want = String(quarterStartISO || '').trim();
  let qISO = '';
  if (want && quarters.some(q => q && q.startISO === want)){
    qISO = want;
  } else if (quarters.length){
    qISO = quarters[quarters.length-1].startISO;
  }
  const summary = qISO ? getTeamQuarterSummary(teamLabel, qISO) : null;
  return { team: teamLabel, quarters, quarterISO: qISO || '', summary };
}

// //////////////////// API (servidas a la UI) ////////////////////
function getMeta(){ return { ssid:_ssid_(), ver:_lastUpdatedToken_(), sheetUrl:getSheetUrl_(), teams:TEAMS_ALLOWED }; }
function getWeeks(){ return computeWeeks_(); }
function getWeekLateAndAbsent(sISO){ return computeWeekTeam_(sISO); }
function getTeamRoster(team){
  const tUp=String(team||'').toUpperCase();
  const key=_ckey_('roster', tUp);
  const hit=_cget_(key);
  if (Array.isArray(hit) && hit.length) return hit;

  const base=_getEntriesSafe_();
  const { roster }=buildIndices_(base.rows);
  const list=[];
  roster.forEach(info=>{
    if (!info || String(info.team||'').toUpperCase() !== tUp) return;
    const k=personKey_(info.name, info.email);
    list.push({ key:k, name:info.name, email:info.email });
  });
  list.sort((a,b)=>a.name.localeCompare(b.name));
  if (list.length){
    _cput_(key,list,TTL.roster);
  } else {
    try{ _cache_().remove(key); }catch(e){}
  }
  return list;
}
function getPersonAll(team, personKeyOrEmail){ return computePersonAll_(team, personKeyOrEmail); }
function setFlagWithAuditAPI(team, email, name, dateISO, flag, actorEmail, clientTime, context, note, expectedVersion){ return setFlagWithAudit_(team,email,name,dateISO,flag,actorEmail,clientTime,context,note,expectedVersion); }
function getViewerEmailAPI(){ return getViewerEmail(); }
function canViewerJustifyAPI(){ return canViewerJustify_(); }

// Trimestre (endpoints)
function getQuarterListAPI(){ return getQuarterList(); }
function getPersonQuarterlyAPI(team, personKeyOrEmail){ return getPersonQuarterly(team, personKeyOrEmail); }
function getTeamQuarterSummaryAPI(team, quarterStartISO){ return getTeamQuarterSummary(team, quarterStartISO); }
function getQuarterBootstrapAPI(team, quarterStartISO){ return getQuarterBootstrap_(team, quarterStartISO); }
function getPersonBootstrapAPI(team, personKeyOrEmail){ return getPersonBootstrap_(team, personKeyOrEmail); }

// ------------ Diagnóstico / reparación (seguro) ------------
function healthCheckAPI(){
  const out = {
    ok: false,
    nowISO: new Date().toISOString(),
    ssid: _ssid_(),
    ver: _verGet_(),
    token: '',
    spreadsheet: null,
    required: {
      sheets: [SH_ENTRIES, SH_OVERRIDES, SH_JUST, SH_SCHED],
      missingSheets: [],
      entriesMissingColumns: []
    },
    triggers: [],
    warnings: [],
    errors: []
  };
  try { out.token = _lastUpdatedToken_(); } catch(err){ out.warnings.push('token: ' + (err && err.message ? err.message : String(err))); }

  let ss = null;
  try {
    ss = getSS_();
    out.spreadsheet = {
      id: ss.getId(),
      name: ss.getName(),
      url: ss.getUrl(),
      timeZone: (ss.getSpreadsheetTimeZone && ss.getSpreadsheetTimeZone()) ? ss.getSpreadsheetTimeZone() : ''
    };
  } catch(err){
    out.errors.push('spreadsheet: ' + (err && err.message ? err.message : String(err)));
    return out;
  }

  try {
    const sheets = ss.getSheets().map(sh => ({
      name: sh.getName(),
      rows: sh.getLastRow(),
      cols: sh.getLastColumn()
    }));
    out.spreadsheet.sheets = sheets;
  } catch(err){
    out.warnings.push('sheets: ' + (err && err.message ? err.message : String(err)));
  }

  // Required sheets
  out.required.missingSheets = out.required.sheets.filter(n => !ss.getSheetByName(n));
  if (!out.required.missingSheets.length){
    try {
      const entries = ss.getSheetByName(SH_ENTRIES);
      const lastCol = Math.max(1, entries.getLastColumn());
      const hdr = entries.getRange(1,1,1,lastCol).getValues()[0].map(v => String(v||'').trim().toLowerCase());
      const need = ['name','team','date','email'];
      out.required.entriesMissingColumns = need.filter(col => !hdr.includes(col));
    } catch(err){
      out.warnings.push('entriesHeaders: ' + (err && err.message ? err.message : String(err)));
    }
  }

  // Triggers (helps detect “I deleted code but triggers still run”)
  try {
    if (typeof ScriptApp !== 'undefined' && ScriptApp && typeof ScriptApp.getProjectTriggers === 'function'){
      const triggers = ScriptApp.getProjectTriggers();
      out.triggers = triggers.map(tr => {
        const handler = (tr && tr.getHandlerFunction) ? tr.getHandlerFunction() : '';
        let exists = false;
        try { exists = (typeof globalThis !== 'undefined' && handler) ? (typeof globalThis[handler] === 'function') : false; } catch(e){}
        let eventType = '';
        try { eventType = tr && tr.getEventType ? String(tr.getEventType()) : ''; } catch(e){}
        let sourceId = '';
        try { sourceId = tr && tr.getTriggerSourceId ? String(tr.getTriggerSourceId() || '') : ''; } catch(e){}
        return { handler, exists, eventType, sourceId };
      });
    }
  } catch(err){
    out.warnings.push('triggers: ' + (err && err.message ? err.message : String(err)));
  }

  out.ok = (out.required.missingSheets.length === 0 && out.required.entriesMissingColumns.length === 0);
  return out;
}

// Crea SOLO las hojas core que requiere el backend (si faltan) y headers mínimos.
// No toca datos existentes de Entries; si Entries falta, lo reporta pero no lo reconstruye.
function ensureCoreSheetsAPI(){
  const res = { ok:false, nowISO:new Date().toISOString(), created:[], ensured:[], warnings:[], errors:[] };
  let ss=null;
  try { ss = getSS_(); } catch(err){ res.errors.push('spreadsheet: ' + (err && err.message ? err.message : String(err))); return res; }

  function ensureSheet(name, headers){
    let sh = ss.getSheetByName(name);
    if (!sh){
      sh = ss.insertSheet(name);
      res.created.push(name);
    } else {
      res.ensured.push(name);
    }
    if (headers && headers.length){
      try {
        if (sh.getLastRow() < 1){
          sh.getRange(1,1,1,headers.length).setValues([headers]);
        }
      } catch(err){
        res.warnings.push(name + ': header ensure failed: ' + (err && err.message ? err.message : String(err)));
      }
    }
    return sh;
  }

  // These are required by _validateSheetStructure_()
  const entries = ss.getSheetByName(SH_ENTRIES);
  if (!entries){
    res.errors.push('Missing required sheet: ' + SH_ENTRIES + ' (cannot auto-recreate safely without your data)');
  }

  const over = ensureSheet(SH_OVERRIDES, ['Date','Status','Team','Email']);
  try { over.getRange('A:A').setNumberFormat('yyyy-MM-dd'); } catch(e){}

  // Justifications: backend can self-heal columns; here we at least ensure the sheet exists.
  try { ensureJustSheet_(); } catch(err){ res.warnings.push('Justifications ensure failed: ' + (err && err.message ? err.message : String(err))); }

  const sched = ensureSheet(SH_SCHED, ['Effective From','Start Time','Grace Minutes','Team','Email']);
  try { sched.getRange('A:A').setNumberFormat('yyyy-MM-dd'); } catch(e){}
  try { sched.getRange('C:C').setNumberFormat('0'); } catch(e){}

  // Optional: recurring WFH rules (safe even if empty)
  const wfh = ensureSheet(SH_WFH, ['Effective From','Effective To','Team','Email','Days','Note']);
  try { wfh.getRange('A:B').setNumberFormat('yyyy-MM-dd'); } catch(e){}

  // Optional but useful for audit
  try { ensureLogSheet_(); } catch(err){ res.warnings.push('JustLog ensure failed: ' + (err && err.message ? err.message : String(err))); }

  // Validate headers if Entries exists
  if (entries){
    try {
      const lastCol = Math.max(1, entries.getLastColumn());
      const hdr = entries.getRange(1,1,1,lastCol).getValues()[0].map(v => String(v||'').trim().toLowerCase());
      const need = ['name','team','date','email'];
      const missing = need.filter(col => !hdr.includes(col));
      if (missing.length){
        res.errors.push('Entries missing required columns: ' + missing.join(', '));
      }
    } catch(err){
      res.warnings.push('Entries header check failed: ' + (err && err.message ? err.message : String(err)));
    }
  }

  res.ok = (res.errors.length === 0);
  return res;
}

// Creates/ensures the WFH sheet with standard headers.
function ensureWFHSheetAPI(){
  try {
    const sh = ensureWFHSheet_();
    return { ok:true, sheet: SH_WFH, url: getSheetUrl_(), rows: sh.getLastRow(), cols: sh.getLastColumn() };
  } catch(err){
    return { ok:false, error: err && err.message ? err.message : String(err) };
  }
}

// Managers-only: upsert a recurring WFH rule for a person (or clear if days empty).
function setWFHRuleWithAuditAPI(team, email, daysText, fromISO, toISO, note){
  return setWFHRuleWithAudit_(team, email, daysText, fromISO, toISO, note);
}

// Managers-only: reset helpers (safety valves)
function clearWFHRulesForEmailAPI(email){
  return clearWFHRules_({ email: String(email||'').trim().toLowerCase() });
}
function clearWFHRulesForTeamAPI(team){
  return clearWFHRules_({ team: normalizeTeam_(team) });
}
function clearAllWFHRulesAPI(){
  return clearWFHRules_({ all: true });
}

// ------------ NUEVO: elegir la última semana con datos reales (única versión) ------------
function getLatestWeekWithDataAPI(){
  const base = _getEntriesSafe_();
  const weeks = computeWeeks_();
  if (!weeks || !weeks.length) {
    return { startISO: '', hasData:false };
  }
  if (!base.rows || !base.rows.length){
    const wk = weeks[weeks.length-1];
    return { startISO: wk.startISO, hasData:false };
  }
  const lastMillis = base.rows.reduce((mx, r)=> Math.max(mx, r.date.getTime()), 0);
  const lastDate = dateOnly_(new Date(lastMillis));
  const wd = +Utilities.formatDate(lastDate, TZ, 'u'); // 1..7
  const monday = addDays_(lastDate, -(wd-1));
  return { startISO: iso_(monday), hasData:true };
}

// ------------ NUEVO: payload inicial para primer paint en 1 sola llamada ------------
function getInitialPayload(){
  const cacheKey = _ckey_('initialPayload');
  const cached = _cget_(cacheKey);
  if (cached) return cached;

  logViewerEvent_('initialPayload');
  const meta = getMeta();                  // calienta token y URL
  const weeks = computeWeeks_();           // cacheado 6h
  const latest = getLatestWeekWithDataAPI();
  const week = latest.startISO ? computeWeekTeam_(latest.startISO) : { startISO:'', endISO:'', teams:{}, specialsTeam:{}, schedulesTeam:{}, sheetUrl:getSheetUrl_(), meta };

  const payload = {
    meta,
    weeks,
    latestWeekISO: latest.startISO || (weeks.length ? weeks[weeks.length-1].startISO : ''),
    hasData: !!latest.hasData,
    week
  };

  _cput_(cacheKey, payload, TTL.initialPayload);
  return payload;
}

function warmCaches(){
  try {
    logViewerEvent_('warmCachesTrigger');
    const payload = getInitialPayload();
    if (payload){
      const weeks = payload.weeks || [];
      const targets = [];
      if (payload.latestWeekISO) targets.push(payload.latestWeekISO);
      if (weeks.length){
        const lastFour = weeks.slice(-4).map(w=>w.startISO).filter(Boolean);
        targets.push(...lastFour);
      }
      const uniq = Array.from(new Set(targets));
      uniq.forEach(startISO => {
        try { computeWeekTeam_(startISO); } catch(inner) { Logger.log('warmCaches computeWeek error '+startISO+': '+inner); }
      });
    }
    Logger.log('warmCaches: ok');
  } catch(err){
    Logger.log('warmCaches error: ' + err);
  }
}

// Optional: keep caches warm so the very first UI load of the day is fast.
function installWarmCachesTrigger(){
  if (typeof ScriptApp === 'undefined' || !ScriptApp || typeof ScriptApp.getProjectTriggers !== 'function'){
    Logger.log('installWarmCachesTrigger: ScriptApp unavailable');
    return;
  }
  const handler = 'warmCaches';
  const triggers = ScriptApp.getProjectTriggers();
  const already = triggers.some(tr => {
    try { return tr && tr.getHandlerFunction && tr.getHandlerFunction() === handler; } catch(e){ return false; }
  });
  if (already){
    Logger.log('installWarmCachesTrigger: already installed');
    return;
  }
  // CacheService max TTL is 6h, so refresh at most every 4–5 hours.
  ScriptApp.newTrigger(handler).timeBased().everyHours(4).create();
  Logger.log('installWarmCachesTrigger: installed (every 4 hours)');
}

function removeWarmCachesTrigger(){
  if (typeof ScriptApp === 'undefined' || !ScriptApp || typeof ScriptApp.getProjectTriggers !== 'function'){
    Logger.log('removeWarmCachesTrigger: ScriptApp unavailable');
    return;
  }
  const handler = 'warmCaches';
  ScriptApp.getProjectTriggers().forEach(tr => {
    try {
      if (tr && tr.getHandlerFunction && tr.getHandlerFunction() === handler){
        ScriptApp.deleteTrigger(tr);
      }
    } catch(e){}
  });
  Logger.log('removeWarmCachesTrigger: done');
}

function resetCaches(){
  try {
    _verBump_();
    const cache = CacheService.getScriptCache();
    try { cache.remove(_ckey_('initialPayload')); } catch(e){}
    try { cache.remove(_ckey_('weeks')); } catch(e){}
    TEAMS_ALLOWED.forEach(team => {
      try { cache.remove(_ckey_('roster', team.toUpperCase())); } catch(e){}
      try { cache.remove(_ckey_('weekData', team.toUpperCase())); } catch(e){}
    });
    const ver = _lastUpdatedToken_();
    const props = PropertiesService.getScriptProperties();
    const all = props.getKeys();
    all.forEach(k => {
      if (k.indexOf('WEEK_SNAPSHOT') === 0) props.deleteProperty(k);
      if (k.indexOf('personAll') >= 0) props.deleteProperty(k);
    });
    Logger.log('resetCaches: ok @'+ver);
  } catch(err){
    Logger.log('resetCaches error: ' + err);
  }
}

function onSpreadsheetChange(e){
  try {
    _verBump_();
    if (e && e.changeType){
      _info_('onSpreadsheetChange -> ' + e.changeType);
    }
  } catch(err){
    _warn_('onSpreadsheetChange error: ' + err);
  }
}

// ------------ doGet minimal que sirve tu UI.html ------------
function doGet() {
  logViewerEvent_('doGet');
  return HtmlService.createHtmlOutputFromFile('UI')
    .setTitle('Office Attendance Tracker'); // nombre del archivo UI.html
}

function logViewerEvent_(eventName){
  try {
    if (!ENABLE_USAGE_LOG_SHEET) return;
    const email = getViewerEmail();
    const sh = ensureUsageLogSheet_();
    sh.appendRow([new Date(), eventName, email]);
  } catch(err){
    Logger.log('logViewerEvent error: ' + err);
  }
}

function ensureUsageLogSheet_(){
  const ss = getSS_();
  const SHEET_NAME = 'UsageLog';
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh){
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1,1,1,3).setValues([['Timestamp','Event','Email']]);
    sh.getRange('A:A').setNumberFormat('yyyy-MM-dd hh:mm:ss');
  } else if (sh.getLastRow() < 1){
    sh.getRange(1,1,1,3).setValues([['Timestamp','Event','Email']]);
  }
  return sh;
}

function _validateSheetStructure_(){
  if (__STRUCTURE_VALIDATED) return;
  const ss = getSS_();
  const entries = ss.getSheetByName(SH_ENTRIES);
  const overrides = ss.getSheetByName(SH_OVERRIDES);
  const just = ss.getSheetByName(SH_JUST);
  const sched = ss.getSheetByName(SH_SCHED);
  if (!entries) throw new Error('Sheet Entries no existe, ejecuta setup()');
  const reqEntries = ['Name','Team','Date','Email'];
  const headerEntries = entries.getRange(1,1,1,entries.getLastColumn()).getValues()[0].map(x=>String(x||'').trim());
  reqEntries.forEach(col=>{
    if (!headerEntries.some(h=>h.toLowerCase()===col.toLowerCase())){
      throw new Error('Entries le falta columna obligatoria: '+col);
    }
  });
  if (!overrides) throw new Error('Sheet Overrides no existe');
  if (!just) throw new Error('Sheet Justifications no existe');
  if (!sched) throw new Error('Sheet Schedules no existe');
  __STRUCTURE_VALIDATED = true;
}

function styleHeaderText_(row){
  if (!row) return;
  for (let i=0;i<row.getNumCells();i++){
    const cell = row.getCell(i);
    if (!cell) continue;
    const txt = cell.editAsText();
    if (txt){
      txt.setBold(true);
      txt.setFontSize(9);
    }
    setCellParagraphAlignment_(cell, DocumentApp.HorizontalAlignment.CENTER);
  }
}

function appendGoalChip_(body, achieved, anchor){
  if (!body) return;
  try {
    const text = achieved ? 'Goal 95% attendance met' : 'Goal 95% attendance missed';
    let insertIndex = body.getNumChildren();
    if (anchor){
      try {
        let node = anchor;
        if (node.getType && node.getType() === DocumentApp.ElementType.TABLE){
          insertIndex = body.getChildIndex(node) + 1;
        } else if (node.getType && node.getType() === DocumentApp.ElementType.INLINE_IMAGE){
          insertIndex = body.getChildIndex(node.getParent()) + 1;
        } else {
          const parent = node.getParent();
          if (parent && parent.getType && parent.getType() === DocumentApp.ElementType.BODY_SECTION){
            insertIndex = body.getChildIndex(node) + 1;
          } else if (parent && parent.getType && parent.getType() === DocumentApp.ElementType.TABLE){
            insertIndex = body.getChildIndex(parent) + 1;
          }
        }
      } catch(err){}
    }
    // Asegurar que insertIndex es válido
    const maxIndex = body.getNumChildren();
    if (insertIndex > maxIndex) insertIndex = maxIndex;
    if (insertIndex < 0) insertIndex = 0;
    
    const paragraph = body.insertParagraph(insertIndex, text);
    paragraph.setBold(true);
    paragraph.setForegroundColor(achieved ? '#0f9d58' : '#d93025');
    paragraph.setSpacingBefore(4);
    paragraph.setSpacingAfter(4);
  } catch(err){
    Logger.log('Error en appendGoalChip_: ' + err);
  }
}

function removeBlankLineAfter_(body, element){
  if (!body || !element) return;
  const index = body.getChildIndex(element);
  if (index < 0) return;
  if (index+1 < body.getNumChildren()){
    const next = body.getChild(index+1);
    if (next && next.getType() === DocumentApp.ElementType.PARAGRAPH && !next.asParagraph().getText()){
      try { safeRemoveElement_(body, next); } catch(err){}
    }
  }
}

function removeBlankLineBefore_(body, element){
  if (!body || !element) return;
  const index = body.getChildIndex(element);
  if (index > 0){
    const prev = body.getChild(index-1);
    if (prev && prev.getType() === DocumentApp.ElementType.PARAGRAPH && !prev.asParagraph().getText()){
      try { safeRemoveElement_(body, prev); } catch(err){}
    }
  }
}

function ensureSpacingAround_(body, element){
  removeBlankLineBefore_(body, element);
  removeBlankLineAfter_(body, element);
}

function setTableNoBorders_(table){
  if (!table) return;
  table.setBorderColor('#d5dae2');
  try {
    table.setBorderTop(1);
    table.setBorderBottom(1);
    table.setBorderLeft(0);
    table.setBorderRight(0);
  } catch(err){}
  const columnCount = (table.getNumRows() > 0) ? table.getRow(0).getNumCells() : 0;
  // Con orientación horizontal hay más espacio, podemos usar tamaños normales
  const isWideTable = columnCount === 11;
  const fontSize = isWideTable ? 9 : 10;
  const paddingV = isWideTable ? 5 : 6;
  const paddingH = isWideTable ? 5 : 6;
  
  for (let r=0;r<table.getNumRows();r++){
    const row = table.getRow(r);
    if (!row) continue;
    for (let c=0;c<row.getNumCells();c++){
      const cell = row.getCell(c);
      if (!cell) continue;
      cell.setPaddingTop(paddingV);
      cell.setPaddingBottom(paddingV);
      cell.setPaddingLeft(c===0 ? paddingH+2 : paddingH);
      cell.setPaddingRight(paddingH);
      const text = cell.editAsText();
      if (text) text.setFontSize(fontSize);
    }
  }
  if (columnCount === 2){
    try {
      table.setColumnWidth(0, 140);
      table.setColumnWidth(1, 280);
    } catch(err){}
  }
  // Tabla mensual de detalle (10 columnas) - con orientación horizontal
  if (columnCount === 10){
    try {
      table.setColumnWidth(0, 95);  // Mes
      table.setColumnWidth(1, 52);  // Esper.
      table.setColumnWidth(2, 52);  // Pres.
      table.setColumnWidth(3, 52);  // Punt.
      table.setColumnWidth(4, 52);  // Tarde
      table.setColumnWidth(5, 58);  // Ausencias
      table.setColumnWidth(6, 52);  // Justif.
      table.setColumnWidth(7, 65);  // % Asist.
      table.setColumnWidth(8, 65);  // % Cumpl.
      table.setColumnWidth(9, 60);  // Score
    } catch(err){}
  }
  // Tabla trimestral de detalle (11 columnas) - optimizada para orientación horizontal
  if (columnCount === 11){
    try {
      table.setColumnWidth(0, 85);  // Persona
      table.setColumnWidth(1, 150); // Email
      table.setColumnWidth(2, 45);  // Esp.
      table.setColumnWidth(3, 45);  // Pres.
      table.setColumnWidth(4, 45);  // Punt.
      table.setColumnWidth(5, 45);  // Tarde
      table.setColumnWidth(6, 45);  // Aus.
      table.setColumnWidth(7, 45);  // Just.
      table.setColumnWidth(8, 58);  // % Asist.
      table.setColumnWidth(9, 58);  // % Cumpl.
      table.setColumnWidth(10, 52); // Score
    } catch(err){}
  }
}

function createDefaultQuarterTemplate() {
  // UPDATED: mejor spacing y validación (trimestral)
  const doc = DocumentApp.create('Plantilla Reporte Trimestral Asistencia');
  const body = doc.getBody();
  body.clear();

  const margin = 0.75 * 72;
  body.setMarginTop(margin);
  body.setMarginBottom(margin);
  body.setMarginLeft(margin);
  body.setMarginRight(margin);
  body.setAttributes({
    [DocumentApp.Attribute.FONT_FAMILY]: 'Arial',
    [DocumentApp.Attribute.FONT_SIZE]: 11
  });

  const addPara = (text, heading) => {
    const p = body.appendParagraph(text);
    if (heading) p.setHeading(heading);
    p.setSpacingBefore(6);
    p.setSpacingAfter(6);
    return p;
  };

  addPara('Reporte Trimestral de Asistencia', DocumentApp.ParagraphHeading.HEADING1);
  addPara('Equipo: {{Equipo}}');
  addPara('Quarter: {{QuarterLabel}}');
  addPara('Periodo: {{QuarterStart}} → {{QuarterEnd}}');
  addPara('Generado: {{GeneratedAt}}');
  body.appendParagraph('');

  addPara('Resumen Ejecutivo', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{ResumenQuarter}}');
  body.appendParagraph('');

  addPara('Indicadores Clave del Quarter', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{IndicadoresQuarter}}');
  body.appendParagraph('');

  addPara('Detalle por Persona', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{QuarterTable}}');
  body.appendParagraph('');

  addPara('Comparativa con Quarters Anteriores', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{ComparativaQuarters}}');
  body.appendParagraph('');

  addPara('Tendencia del equipo', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{QuarterChart}}');

  const id = doc.getId();
  PropertiesService.getScriptProperties().setProperty('REPORT_TEMPLATE_Q_ID', id);
  Logger.log('Plantilla trimestral creada: ' + doc.getUrl());
  return id;
}

function createDefaultAttendanceTemplate() {
  // UPDATED: mejor spacing y validación (mensual)
  const doc = DocumentApp.create('Plantilla Reporte Mensual Asistencia');
  const body = doc.getBody();
  body.clear();

  const margin = 0.75 * 72;
  body.setMarginTop(margin);
  body.setMarginBottom(margin);
  body.setMarginLeft(margin);
  body.setMarginRight(margin);
  body.setAttributes({
    [DocumentApp.Attribute.FONT_FAMILY]: 'Arial',
    [DocumentApp.Attribute.FONT_SIZE]: 11
  });

  const addPara = (text, heading) => {
    const p = body.appendParagraph(text);
    if (heading) p.setHeading(heading);
    p.setSpacingBefore(6);
    p.setSpacingAfter(6);
    return p;
  };

  addPara('Reporte de Asistencia', DocumentApp.ParagraphHeading.HEADING1);
  addPara('{{MesTitulo}}', DocumentApp.ParagraphHeading.HEADING2);
  addPara('Nombre: {{Nombre}}');
  addPara('Email: {{Email}}');
  addPara('Equipo: {{Team}}');
  addPara('Generado: {{GeneratedAt}}');
  body.appendParagraph('');

  addPara('Métricas Clave', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{MetricasResumen}}');
  body.appendParagraph('');

  addPara('Resumen Mensual', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{ResumenMensual}}');
  addPara('{{TablaMensual}}');
  body.appendParagraph('');

  addPara('Análisis de Patrones', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{PatronesAsistencia}}');
  body.appendParagraph('');

  addPara('Tendencia', DocumentApp.ParagraphHeading.HEADING2);
  addPara('{{ChartPlaceholder}}');

  const id = doc.getId();
  PropertiesService.getScriptProperties().setProperty('REPORT_TEMPLATE_ID', id);
  Logger.log('Plantilla mensual creada: ' + doc.getUrl());
  return id;
}
 function devGenerateMonthly() {
     const result = generatePersonReportAPI('Sales', 'john.doe@yourcompany.com', '2025-09');
     Logger.log(JSON.stringify(result, null, 2));
   }