import { NextResponse } from "next/server";
import { requireApiPermission } from "@/modules/auth/guards";
import { handleApiError, parseBody } from "@/modules/shared/api";
import { z } from "zod";
import { linkUnmatchedAccession } from "@/modules/laboratory/unmatched";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const linkSchema = z.object({ patientId: z.string().min(1, "Select a patient") });

/** POST /api/laboratory/unmatched/[id]/link — attaches a staged accession to a patient. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireApiPermission("lab.access");
    const { id } = await params;
    const input = await parseBody(linkSchema, req);
    const result = await linkUnmatchedAccession(id, input.patientId, actor);
    return NextResponse.json({
      order: result.order,
      patient: { uhid: result.patient.uhid, name: result.patient.name },
      documentsAttached: result.documentsAttached,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
