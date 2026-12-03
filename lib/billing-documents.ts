import "server-only";

export type BillingSnapshot = {
  document_reference: string;
  document_type: "PROVISIONAL_RECEIPT" | "FINAL_INVOICE";
  checkout_reference: string;
  order_number?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  document_date: string;
  items: Array<{ product_name: string; size?: string | null; quantity: number; unit_price_paise: number; line_total_paise: number }>;
  subtotal_paise: number;
  discount_paise: number;
  shipping_paise: number;
  tax_paise: number;
  total_paise: number;
  reported_amount_paise?: number | null;
  payment_method: "UPI";
  payment_status: "VERIFICATION_PENDING" | "VERIFIED";
  shipping_address?: Record<string, unknown> | null;
};

function money(value: number) { return `INR ${(Number(value || 0) / 100).toFixed(2)}`; }
function pdfText(value: unknown) { return String(value ?? "").replace(/[^\x20-\x7e]/g, "?").replace(/[\\()]/g, "\\$&"); }
function wrap(value: string, width = 88) { const words = value.split(/\s+/); const lines: string[] = []; let line = ""; for (const word of words) { if ((line + " " + word).trim().length > width) { if (line) lines.push(line); line = word; } else line = (line + " " + word).trim(); } if (line) lines.push(line); return lines; }

export function billingSnapshotLines(snapshot: BillingSnapshot) {
  const lines = [
    "WEDRIP",
    snapshot.document_type === "PROVISIONAL_RECEIPT" ? "PROVISIONAL PAYMENT-SUBMISSION RECEIPT" : "CONFIRMED PAYMENT RECEIPT",
    `Document reference: ${snapshot.document_reference}`,
    `Checkout reference: ${snapshot.checkout_reference}`,
    snapshot.order_number ? `Order number: ${snapshot.order_number}` : "",
    `Document date: ${new Date(snapshot.document_date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
    `Customer: ${snapshot.customer_name || "Customer"}`,
    `Payment method: ${snapshot.payment_method}`,
    `Payment status: ${snapshot.payment_status}`,
    "",
    "ITEMS",
    ...snapshot.items.map((item) => `${item.product_name}${item.size ? ` / ${item.size}` : ""} | Qty ${item.quantity} | ${money(item.unit_price_paise)} each | ${money(item.line_total_paise)}`),
    "",
    `Subtotal: ${money(snapshot.subtotal_paise)}`,
    `Discount: -${money(snapshot.discount_paise)}`,
    `Shipping: ${money(snapshot.shipping_paise)}`,
    `Tax: ${money(snapshot.tax_paise)}`,
    `Expected payable amount: ${money(snapshot.total_paise)}`,
    snapshot.reported_amount_paise == null ? "" : `Customer-reported payment amount: ${money(snapshot.reported_amount_paise)}`,
    "",
    snapshot.document_type === "PROVISIONAL_RECEIPT" ? "PAYMENT VERIFICATION PENDING" : "",
    "",
    snapshot.document_type === "PROVISIONAL_RECEIPT"
      ? "Thank you for shopping with WeDrip. We have received your payment details and are verifying your transaction. Your order will be confirmed once your payment has been verified."
      : "Your payment has been verified, and your WeDrip order is confirmed. We're now preparing your items.",
  ];
  return lines.flatMap((line) => wrap(line));
}

export function createBillingPdf(snapshot: BillingSnapshot) {
  const lines = billingSnapshotLines(snapshot);
  const commands = ["BT", "/F1 12 Tf", "50 760 Td", ...lines.flatMap((line, index) => [`(${pdfText(line)}) Tj`, index === lines.length - 1 ? "" : "0 -18 Td"]), "ET"].filter(Boolean).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(commands, "latin1")} >>\nstream\n${commands}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n"; const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) { offsets.push(Buffer.byteLength(pdf, "latin1")); pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`; }
  const xref = Buffer.byteLength(pdf, "latin1"); pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n `).join("\n")}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}
