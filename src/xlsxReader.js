/* Excel ফাইল থেকে চারটি শিটের কাঁচা সারি পড়ে (A1 থেকে শুরু ধরে) */
const XLSX = require('xlsx');
function rowsOf(wb, key, idx) {
  const name = wb.SheetNames.find(n => n.includes(key)) || wb.SheetNames[idx];
  if (!name) return [];
  const ws = wb.Sheets[name];
  if (!ws['!ref']) return [];
  const r = XLSX.utils.decode_range(ws['!ref']);
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: r.e });
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
}
function readLegacy(file) {
  const wb = XLSX.readFile(file, { cellDates: false });
  return {
    dashboard: rowsOf(wb, 'ড্যাশ', 0),
    customers: rowsOf(wb, 'কাস্টমার', 1),
    tracker: rowsOf(wb, 'ট্র্যাকার', 2),
    fund: rowsOf(wb, 'ফান্ড', 3)
  };
}
module.exports = { readLegacy };
