import { formatRWF } from "@/lib/format";

export type PrintableOrderItem = {
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
};

export type PrintableOrder = {
  order_number: string;
  status: string;
  customer_name?: string | null;
  notes?: string | null;
  created_at: string;
  total_amount: number;
  items: PrintableOrderItem[];
  payment_method?: string | null;
  paid_at?: string | null;
  payment_reference?: string | null;
};

const PAYMENT_LABELS: Record<string, string> = {
  cash: "Cash",
  mtn_momo: "MTN MoMo",
  airtel_money: "Airtel Money",
  card: "Card",
};

const BUSINESS_NAME = "Velvet Lounge Bar & Grill";
const BUSINESS_LOCATION = "Kigali, Rwanda";

function baseStyles() {
  return `
    * { box-sizing: border-box; }
    body { font-family: 'Helvetica', Arial, sans-serif; color: #000; padding: 24px; }
    h1, h2, h3 { margin: 0; }
    .center { text-align: center; }
    .right { text-align: right; }
    .muted { color: #555; font-size: 12px; }
    .row { display: flex; justify-content: space-between; align-items: center; }
    .hr { border: 0; border-top: 1px dashed #000; margin: 12px 0; }
    .solid { border: 0; border-top: 1px solid #000; margin: 12px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 6px 4px; text-align: left; }
    th { border-bottom: 1px solid #000; }
    .total-row td { font-size: 16px; font-weight: bold; border-top: 2px solid #000; padding-top: 8px; }
    .status {
      display: inline-block; padding: 4px 12px; border: 2px solid #000;
      font-weight: bold; letter-spacing: 1px; text-transform: uppercase;
    }
    .status.unpaid { color: #b00; border-color: #b00; }
    .status.paid { color: #060; border-color: #060; }
    .pay-info { margin-top: 8px; font-size: 13px; }
    .pay-info strong { display: inline-block; min-width: 90px; }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  `;
}

function openPrintWindow(title: string, bodyHtml: string) {
  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) return;
  w.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>${baseStyles()}</style>
</head>
<body>
${bodyHtml}
<script>
  window.onload = function() { setTimeout(function(){ window.print(); }, 200); };
  window.onafterprint = function() { window.close(); };
</script>
</body>
</html>`);
  w.document.close();
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" :
    c === "<" ? "&lt;" :
    c === ">" ? "&gt;" :
    c === '"' ? "&quot;" : "&#39;",
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-GB", {
    year: "numeric", month: "short", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  });
}

export function printCustomerBill(order: PrintableOrder) {
  // Use thermal-sized receipt for unpaid orders to keep size consistent
  if (order.status === "unpaid") {
    printThermalReceipt(order);
    return;
  }
  const statusClass =
    order.status === "unpaid" ? "unpaid" :
    order.status === "paid" ? "paid" : "";
  const statusLabel =
    order.status === "unpaid" ? "NOT PAID" :
    order.status === "pending_payment" ? "PENDING PAYMENT" :
    order.status === "paid" ? "PAID" :
    order.status === "cancelled" ? "CANCELLED" : order.status;
  const payInfo = order.status === "paid" ? `
    <hr class="hr" />
    <div class="pay-info">
      <div><strong>Method:</strong> ${escapeHtml(PAYMENT_LABELS[order.payment_method ?? ""] ?? order.payment_method ?? "—")}</div>
      ${order.paid_at ? `<div><strong>Paid at:</strong> ${formatDate(order.paid_at)}</div>` : ""}
      ${order.payment_reference ? `<div><strong>Ref:</strong> ${escapeHtml(order.payment_reference)}</div>` : ""}
    </div>
  ` : "";

  const itemRows = order.items.map((it) => `
    <tr>
      <td>${escapeHtml(it.product_name)}</td>
      <td class="right">${it.quantity}</td>
      <td class="right">${formatRWF(it.unit_price)}</td>
      <td class="right">${formatRWF(it.line_total)}</td>
    </tr>
  `).join("");

  const html = `
    <div class="center">
      <h2>${BUSINESS_NAME}</h2>
      <div class="muted">${BUSINESS_LOCATION}</div>
    </div>
    <hr class="solid" />
    <div class="row">
      <div>
        <div><strong>Order:</strong> ${escapeHtml(order.order_number)}</div>
        <div class="muted">${formatDate(order.created_at)}</div>
        ${order.customer_name ? `<div><strong>Customer:</strong> ${escapeHtml(order.customer_name)}</div>` : ""}
      </div>
      <div class="right">
        <span class="status ${statusClass}">${statusLabel}</span>
      </div>
    </div>
    <hr class="hr" />
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th class="right">Qty</th>
          <th class="right">Price</th>
          <th class="right">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
        <tr class="total-row">
          <td colspan="3">TOTAL (RWF)</td>
          <td class="right">${formatRWF(order.total_amount)}</td>
        </tr>
      </tbody>
    </table>
    ${order.notes ? `<hr class="hr" /><div class="muted"><strong>Notes:</strong> ${escapeHtml(order.notes)}</div>` : ""}
    ${payInfo}
    <hr class="hr" />
    <div class="center muted">Thank you · Murakoze cyane</div>
  `;
  openPrintWindow(`Bill ${order.order_number}`, html);
}

export function printBarTicket(order: PrintableOrder) {
  const itemRows = order.items.map((it) => `
    <tr>
      <td style="font-size:18px;font-weight:bold;">${escapeHtml(it.product_name)}</td>
      <td class="right" style="font-size:22px;font-weight:bold;">× ${it.quantity}</td>
    </tr>
  `).join("");

  const html = `
    <div class="center">
      <h2>BAR TICKET</h2>
      <div><strong>${escapeHtml(order.order_number)}</strong></div>
      <div class="muted">${formatDate(order.created_at)}</div>
      ${order.customer_name ? `<div><strong>${escapeHtml(order.customer_name)}</strong></div>` : ""}
    </div>
    <hr class="solid" />
    <table>
      <tbody>${itemRows}</tbody>
    </table>
    ${order.notes ? `<hr class="hr" /><div><strong>Notes:</strong> ${escapeHtml(order.notes)}</div>` : ""}
  `;
  openPrintWindow(`Bar Ticket ${order.order_number}`, html);
}

// ============= THERMAL (58mm) RECEIPT =============
function thermalStyles() {
  return `
    @page { size: 58mm auto; margin: 0mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    /* Reduce the printed content width slightly so it fits inside
       common thermal printer non-printable margins. Add wrapping so
       long product names don't overflow and get trimmed. */
    body { font-family: 'Courier New', monospace; color: #000; padding: 1mm; width: 54mm; max-width: 54mm; font-size: 10px; line-height: 1.15; overflow-wrap: anywhere; word-break: break-word; }
    h2, h3 { margin: 0; }
    .center { text-align: center; }
    .right { text-align: right; }
    .row { display: flex; justify-content: space-between; }
    .hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; table-layout: fixed; }
    td { padding: 1px 0; vertical-align: top; word-break: break-word; overflow-wrap: anywhere; }
    .total { font-weight: bold; font-size: 13px; border-top: 1px solid #000; padding-top: 4px; }
    .status { display: inline-block; padding: 2px 6px; border: 1px solid #000; font-weight: bold; }
    td:first-child { width: 65%; }
    td:last-child { width: 35%; text-align: right; }
    @media print { body { padding: 1mm; } .no-print { display: none; } }
  `;
}

function openThermalWindow(title: string, body: string) {
  const w = window.open("", "_blank", "width=320,height=700");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${title}</title>
<style>${thermalStyles()}</style></head><body>${body}
<script>window.onload=function(){setTimeout(function(){window.print();},200);};window.onafterprint=function(){window.close();};</script>
</body></html>`);
  w.document.close();
}

export function printThermalReceipt(order: PrintableOrder) {
  const statusLabel =
    order.status === "unpaid" ? "NOT PAID" :
    order.status === "paid" ? "PAID" :
    order.status === "pending_payment" ? "PENDING" :
    order.status === "cancelled" ? "CANCELLED" : order.status;

  const itemRows = order.items.map((it) => `
    <tr><td colspan="2">${escapeHtml(it.product_name)}</td></tr>
    <tr>
      <td>&nbsp;&nbsp;${it.quantity} × ${formatRWF(it.unit_price)}</td>
      <td class="right">${formatRWF(it.line_total)}</td>
    </tr>
  `).join("");

  const payInfo = order.status === "paid" ? `
    <hr class="hr" />
    <div>Method: ${escapeHtml(PAYMENT_LABELS[order.payment_method ?? ""] ?? order.payment_method ?? "—")}</div>
    ${order.paid_at ? `<div>Paid: ${formatDate(order.paid_at)}</div>` : ""}
    ${order.payment_reference ? `<div>Ref: ${escapeHtml(order.payment_reference)}</div>` : ""}
  ` : "";

  const html = `
    <div class="center">
      <h3>${BUSINESS_NAME}</h3>
      <div>${BUSINESS_LOCATION}</div>
    </div>
    <hr class="hr" />
    <div><strong>Order:</strong> ${escapeHtml(order.order_number)}</div>
    <div>${formatDate(order.created_at)}</div>
    ${order.customer_name ? `<div>Cust: ${escapeHtml(order.customer_name)}</div>` : ""}
    <div class="center" style="margin:4px 0;"><span class="status">${statusLabel}</span></div>
    <hr class="hr" />
    <table><tbody>${itemRows}</tbody></table>
    <hr class="hr" />
    <div class="row total"><span>TOTAL</span><span>${formatRWF(order.total_amount)}</span></div>
    ${payInfo}
    ${order.notes ? `<hr class="hr" /><div>${escapeHtml(order.notes)}</div>` : ""}
    <hr class="hr" />
    <div class="center">Murakoze cyane</div>
    <div class="center">Thank you</div>
  `;
  openThermalWindow(`Receipt ${order.order_number}`, html);
}

export function printThermalBarTicket(order: PrintableOrder) {
  const itemRows = order.items.map((it) => `
    <tr>
      <td style="font-size:14px;font-weight:bold;">${escapeHtml(it.product_name)}</td>
      <td class="right" style="font-size:16px;font-weight:bold;">× ${it.quantity}</td>
    </tr>
  `).join("");
  const html = `
    <div class="center"><h3>BAR TICKET</h3>
      <div><strong>${escapeHtml(order.order_number)}</strong></div>
      <div>${formatDate(order.created_at)}</div>
      ${order.customer_name ? `<div><strong>${escapeHtml(order.customer_name)}</strong></div>` : ""}
    </div>
    <hr class="hr" />
    <table><tbody>${itemRows}</tbody></table>
    ${order.notes ? `<hr class="hr" /><div>${escapeHtml(order.notes)}</div>` : ""}
  `;
  openThermalWindow(`Bar ${order.order_number}`, html);
}
