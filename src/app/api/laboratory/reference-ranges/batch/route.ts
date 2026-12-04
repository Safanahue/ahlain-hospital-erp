import { NextResponse } from "next/server";
import { requireApiPermission } from "@/modules/auth/guards";
import { handleApiError, parseBody } from "@/modules/shared/api";
import { createRefRangeBatchSchema } from "@/modules/laboratory/schemas";
import { createReferenceRangeBatch } from "@/modules/laboratory/service";

/**
 * Adds several parameter/range rows to a single test in one save.
 * Existing library rows are never modified, merged or deleted here.
 */
export async function POST(req: Request) {
  try {
    const user = await requireApiPermission("lab.masters");
    const input = await parseBody(createRefRangeBatchSchema, req);
    const ranges = await createReferenceRangeBatch(input, user);
    return NextResponse.json({ ranges, total: ranges.length }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
