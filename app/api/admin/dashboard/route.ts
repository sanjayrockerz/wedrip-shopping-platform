import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { apiErrorResponse, PublicApiError } from "@/lib/http";
import { getBusinessMonthBounds, getBusinessWeekBounds, getBusinessYearBounds } from "@/lib/reporting-period";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, ["SUPER_ADMIN", "ADMIN"]);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status, headers: { "Cache-Control": "private, no-store" } });
  try {
    const week = getBusinessWeekBounds();
    const month = getBusinessMonthBounds();
    const year = getBusinessYearBounds();
    const [weeklyResult, monthlyResult, yearlyResult] = await Promise.all([
      auth.client.rpc("get_admin_reporting_summary", { p_week_start: week.start, p_week_end: week.end }),
      auth.client.rpc("get_admin_reporting_period_summary", { p_period_start: month.start, p_period_end: month.end }),
      auth.client.rpc("get_admin_reporting_period_summary", { p_period_start: year.start, p_period_end: year.end }),
    ]);
    if (weeklyResult.error || monthlyResult.error || yearlyResult.error) throw new PublicApiError("Reporting data is unavailable until the reporting migrations are applied.", 503);
    const report = { ...weeklyResult.data, monthly: monthlyResult.data, yearly: yearlyResult.data, month_start: month.start, month_end: month.end, year_start: year.start, year_end: year.end };
    const [designs, lowStock] = await Promise.all([
      auth.client.from("designs").select("id", { count: "exact", head: true }).in("status", ["UPLOADED", "IN_REVIEW"]),
      auth.client.from("product_variants").select("id", { count: "exact", head: true }).not("stock_quantity", "is", null).lte("stock_quantity", 5),
    ]);
    return Response.json({ report, operational: { designs_awaiting_review: designs.count ?? 0, low_stock_variants: lowStock.count ?? 0 }, refresh: { requested_at: new Date().toISOString(), week }, }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiErrorResponse(error, "Dashboard data could not be loaded."); }
}
