//DocTemplate.gs, usado para generar el template de los reportes de asistencia

function createDefaultAttendanceTemplate() {
  // UPDATED: mejor spacing y validación (reporte individual de asistencia)
  const doc = DocumentApp.create('Plantilla Reporte Individual Asistencia');
  const body = doc.getBody();
  body.clear();

  const margin = 0.6 * 72; // Margen reducido para acomodar tablas anchas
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

function createDefaultQuarterTemplate() {
  // UPDATED: mejor spacing y validación (trimestral)
  const doc = DocumentApp.create('Plantilla Reporte Trimestral Asistencia');
  const body = doc.getBody();
  body.clear();

  const margin = 0.6 * 72; // Margen reducido para acomodar tablas anchas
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