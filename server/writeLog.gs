function writeLog_(items, postedId) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName('Журнал');
  const date = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy');
  const done = items.map(it => {
    const row = sh.getLastRow() + 1, what = (it.what || '') + ' (через Джарвис)';
    sh.getRange(row, 1, 1, 8).setValues([[date, it.project, it.direction || '', what, String(it.count || 1), '0', it.sub || '', String(it.weight || 1)]]);
    sh.getRange(row, 9).setFormula('=IFERROR(VALUE(E' + row + ')*VALUE(H' + row + ');0)');
    return what;
  });
  P.setProperty('LAST_LOG', JSON.stringify({what: done, posted: postedId || ''}));
}
