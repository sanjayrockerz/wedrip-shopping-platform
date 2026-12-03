import { NextRequest } from "next/server";
import { getAuthedSupabase } from "@/lib/supabase/request";
import { createBillingPdf, type BillingSnapshot } from "@/lib/billing-documents";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedSupabase(request);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const { data, error } = await auth.client.from("billing_documents").select("document_reference,document_type,snapshot").eq("checkout_id", id).eq("document_type", "PROVISIONAL_RECEIPT").maybeSingle();
  if (error) return Response.json({ error: "Receipt unavailable." }, { status: 500 });
  if (!data) return Response.json({ error: "Receipt not found." }, { status: 404 });
  const pdf = createBillingPdf(data.snapshot as BillingSnapshot);
  return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${data.document_reference}.pdf"`, "Cache-Control": "private, no-store" } });
}
