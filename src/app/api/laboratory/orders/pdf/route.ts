import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { requireApiPermission } from "@/modules/auth/guards";
import { handleApiError } from "@/modules/shared/api";
import { listLabOrders } from "@/modules/laboratory/service";
import { getOrderReport } from "@/modules/laboratory/results";
import { buildLabReportPdf } from "@/modules/laboratory/report-pdf";
import { getHospitalSettings } from "@/modules/billing/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ORDERS = 250;

/**
 * GET /api/laboratory/orders/pdf?q=&from=&to=&status=&department=&patientId=
 *
 * One PDF containing every accession that matches the filters currently applied
 * on screen — not just the visible page. Each accession keeps its own report page,
 * so a date-wise or patient-wise download is a stack of the same reports that can
 * be opened individually.
 */
export async function GET(req: Request) {
  try {
    await requireApiPermission("lab.access");
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? "";
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    const status = url.searchParams.get("status") ?? "ALL";
    const department = url.searchParams.get("department") ?? "ALL";
    const patientId = url.searchParams.get("patientId") ?? "";

    // The register validates pageSize at 100, so walk the pages until the filter
    // is exhausted (bounded by MAX_ORDERS) instead of exporting the visible page.
    const collected: Awaited<ReturnType<typeof listLabOrders>>["items"] = [];
    for (let page = 1; page <= Math.ceil(MAX_ORDERS / 100); page += 1) {
      const listing = await listLabOrders({ q, from, to, status, department, page, pageSize: 100 });
      collected.push(...listing.items);
      if (listing.items.length < 100 || collected.length >= MAX_ORDERS) break;
    }

    const orders = patientId
      ? collected.filter((order) => order.patientId === patientId)
      : collected;

    if (orders.length === 0) {
      return NextResponse.json({ error: "No laboratory accessions match these filters" }, { status: 404 });
    }

    const settings = await getHospitalSettings();
    const merged = await PDFDocument.create();
    let added = 0;

    for (const listed of orders) {
      const order = await getOrderReport(listed.id);
      if (!order) continue;
      const bytes = await buildLabReportPdf(order, {
        hospitalName: settings.hospitalName,
        addressLine1: settings.address,
        phone: settings.phone,
      });
      const single = await PDFDocument.load(bytes);
      const pages = await merged.copyPages(single, single.getPageIndices());
      for (const page of pages) merged.addPage(page);
      added += 1;
    }

    if (added === 0) {
      return NextResponse.json({ error: "No reports could be generated" }, { status: 404 });
    }

    const bytes = await merged.save();
    const label = from || to ? `${from || "start"}_to_${to || "today"}` : new Date().toISOString().slice(0, 10);

    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="lab-reports-${label}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Report-Count": String(added),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
