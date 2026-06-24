import * as XLSX from "xlsx";

export function exportToExcel(filename: string, sheets: Record<string, any[]>) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 30));
  }
  XLSX.writeFile(wb, filename);
}

export function printHtmlReport(title: string, html: string) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${title}</title>
<style>
  body { font-family: Helvetica, Arial, sans-serif; padding: 32px; color: #000; }
  h1 { margin: 0 0 4px; } .muted { color: #555; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
  th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid #ddd; }
  th { background: #f3f3f3; }
  .right { text-align: right; }
  .totals { margin-top: 16px; font-weight: bold; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style></head><body>${html}
<script>window.onload=function(){setTimeout(function(){window.print();},250);};window.onafterprint=function(){window.close();};</script>
</body></html>`);
  w.document.close();
}
