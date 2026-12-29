/* ── Clockyn Export Utility ── */
/* Requires: SheetJS (xlsx) + jsPDF + jsPDF-AutoTable via CDN */

function exportExcel(rows, columns, filename) {
  var header = columns.map(function(c) { return c.label; });
  var data   = rows.map(function(r) {
    return columns.map(function(c) { return r[c.key] !== undefined ? r[c.key] : '—'; });
  });
  var ws = XLSX.utils.aoa_to_sheet([header].concat(data));
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');

  // Column widths
  ws['!cols'] = columns.map(function(c) { return { wch: Math.max(c.label.length + 4, 16) }; });

  XLSX.writeFile(wb, filename + '.xlsx');
}

function exportPDF(rows, columns, filename, title) {
  var doc = new jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(30, 30, 30);
  doc.text(title, 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(120, 120, 120);
  doc.text('Generated: ' + new Date().toLocaleString(), 40, 56);

  var head = [columns.map(function(c) { return c.label; })];
  var body = rows.map(function(r) {
    return columns.map(function(c) { return String(r[c.key] !== undefined ? r[c.key] : '—'); });
  });

  doc.autoTable({
    head: head,
    body: body,
    startY: 68,
    styles: { fontSize: 8, cellPadding: 5 },
    headStyles: { fillColor: [30, 40, 60], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    margin: { left: 40, right: 40 },
  });

  doc.save(filename + '.pdf');
}

/* A workbook with several sheets: sheets = [{ name, rows, columns }] (same row/column shape as exportExcel). Sheet names are cut to 31 characters. */
function exportExcelSheets(sheets, filename) {
  var wb = XLSX.utils.book_new();
  sheets.forEach(function(sh) {
    var header = sh.columns.map(function(c) { return c.label; });
    var data   = sh.rows.map(function(r) {
      return sh.columns.map(function(c) { return r[c.key] !== undefined ? r[c.key] : '—'; });
    });
    var ws = XLSX.utils.aoa_to_sheet([header].concat(data));
    ws['!cols'] = sh.columns.map(function(c) { return { wch: Math.max(c.label.length + 4, 16) }; });
    XLSX.utils.book_append_sheet(wb, ws, String(sh.name).slice(0, 31));
  });
  XLSX.writeFile(wb, filename + '.xlsx');
}

/* One PDF with several tables one under the other: tables = [{ title, rows, columns }]. */
function exportPDFTables(tables, filename, title) {
  var doc = new jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(30, 30, 30);
  doc.text(title, 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(120, 120, 120);
  doc.text('Generated: ' + new Date().toLocaleString(), 40, 56);

  var y = 68;
  tables.forEach(function(t, i) {
    if (i > 0) {
      y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 28;
      doc.setFontSize(11);
      doc.setTextColor(30, 30, 30);
      doc.text(t.title, 40, y - 8);
    }
    doc.autoTable({
      head: [t.columns.map(function(c) { return c.label; })],
      body: t.rows.map(function(r) {
        return t.columns.map(function(c) { return String(r[c.key] !== undefined ? r[c.key] : '—'); });
      }),
      startY: y,
      styles: { fontSize: 8, cellPadding: 5 },
      headStyles: { fillColor: [30, 40, 60], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 247, 250] },
      margin: { left: 40, right: 40 },
    });
  });

  doc.save(filename + '.pdf');
}

/* ── Export dropdown toggle ── */
function toggleExportMenu(id) {
  var menu = document.getElementById(id);
  var isOpen = menu.classList.contains('open');
  document.querySelectorAll('.export-menu').forEach(function(m) { m.classList.remove('open'); });
  if (!isOpen) menu.classList.add('open');
}

document.addEventListener('click', function(e) {
  if (!e.target.closest('.export-wrap')) {
    document.querySelectorAll('.export-menu').forEach(function(m) { m.classList.remove('open'); });
  }
});
