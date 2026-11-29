import "server-only";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModulePermission } from "@/modules/auth/require-permission";
import { ApiError } from "@/modules/shared/api";
import { writeAuditLog } from "@/modules/audit/audit";

export type UnmatchedQuery = {
  q?: string;
  reason?: "all" | "UNMATCHED" | "AMBIGUOUS";
  page?: number;
  pageSize?: number;
};

type StoredResult = {
  parameterName?: string;
  resultValue?: string | number;
  unit?: string | null;
  referenceRange?: string | null;
};

/**
 * Historical accessions that could not be attached to a patient automatically.
 * They are read back verbatim from the staging table, never re-derived, so the
 * review screen shows exactly what the Xpertz archive recorded.
 */
export async function listUnmatchedAccessions(query: UnmatchedQuery = {}) {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const pageSize = Math.min(100, Math.max(5, Math.trunc(query.pageSize ?? 20)));
  const where: Prisma.LabUnmatchedAccessionWhereInput = { status: "PENDING" };

  if (query.reason && query.reason !== "all") where.reason = query.reason;
  if (query.q?.trim()) {
    const term = query.q.trim();
    where.OR = [
      { patientName: { contains: term, mode: "insensitive" } },
      { reportNo: { contains: term, mode: "insensitive" } },
      { orderNo: { contains: term, mode: "insensitive" } },
      { doctor: { contains: term, mode: "insensitive" } },
      { candidates: { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, items, pending] = await Promise.all([
    prisma.labUnmatchedAccession.count({ where }),
    prisma.labUnmatchedAccession.findMany({
      where,
      orderBy: [{ registeredAt: "desc" }, { patientName: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.labUnmatchedAccession.count({ where: { status: "PENDING" } }),
  ]);

  return {
    items,
    total,
    pending,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function countUnmatchedAccessions() {
  return prisma.labUnmatchedAccession.count({ where: { status: "PENDING" } });
}

/**
 * Resolves the UHIDs recorded when a name was ambiguous, so the reviewer can pick
 * between the actual patients rather than searching from scratch.
 */
export async function resolveCandidatePatients(candidates: string | null) {
  if (!candidates) return [];
  const uhids = candidates
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!uhids.length) return [];
  return prisma.patient.findMany({
    where: { uhid: { in: uhids } },
    select: { id: true, uhid: true, name: true, age: true, gender: true },
    orderBy: { uhid: "asc" },
  });
}

/**
 * Attaches a staged historical accession to a patient. This is the only way an
 * unmatched record becomes a real lab order, and it is always a human decision.
 *
 * The original accession number, date, tests, values, units and reference ranges
 * are written exactly as recorded; nothing is regenerated.
 */
export async function linkUnmatchedAccession(id: string, patientId: string, actor: User) {
  await requireModulePermission(actor, "lab.masters");

  return prisma.$transaction(async (tx) => {
    const staged = await tx.labUnmatchedAccession.findUnique({ where: { id } });
    if (!staged) throw new ApiError(404, "Unmatched accession not found");
    if (staged.status !== "PENDING") {
      throw new ApiError(400, "This accession has already been linked");
    }
    if (!staged.registeredAt) {
      throw new ApiError(
        400,
        "This accession has no recorded date in the source archive and cannot be linked without inventing one",
      );
    }

    const patient = await tx.patient.findUnique({ where: { id: patientId } });
    if (!patient) throw new ApiError(404, "Patient not found");

    const departments = Array.isArray(staged.departments)
      ? (staged.departments as string[]).filter((value) => typeof value === "string" && value.trim())
      : staged.department
        ? [staged.department]
        : ["LABORATORY"];
    const results = Array.isArray(staged.results) ? (staged.results as StoredResult[]) : [];

    let orderNo = staged.orderNo;
    let suffix = 1;
    while (await tx.labOrder.findUnique({ where: { orderNo }, select: { id: true } })) {
      suffix += 1;
      orderNo = `${staged.orderNo}-${suffix}`;
    }

    const order = await tx.labOrder.create({
      data: {
        orderNo,
        reportNo: staged.reportNo ?? orderNo,
        patientId: patient.id,
        orderedById: actor.id,
        testName: departments.join(", ").slice(0, 240),
        department: departments[0] ?? null,
        priority: "ROUTINE",
        costPaise: staged.amountPaise,
        status: "VERIFIED",
        verifiedById: actor.id,
        verifiedAt: staged.registeredAt,
        createdAt: staged.registeredAt,
        findings: staged.doctor ? `Historic referral: ${staged.doctor}` : null,
        sourceSystem: staged.sourceSystem,
        sourceTable: "heamatology",
        sourceRef: staged.sourceRef,
        sourceMatchConfidence: "MANUAL",
        sourceMatchNote: `Linked manually by ${actor.name} from the unmatched queue`,
        tests: {
          create: departments.map((department, index) => ({
            testName: department,
            department,
            pricePaise: index === 0 ? staged.amountPaise : 0,
            status: "VERIFIED",
            sortOrder: index,
          })),
        },
        results: {
          create: results.map((row, index) => ({
            parameterName: String(row.parameterName ?? "").slice(0, 200),
            resultValue: String(row.resultValue ?? "").slice(0, 500),
            unit: row.unit ?? "",
            referenceRange: row.referenceRange ?? null,
            flag: "NONE",
            sortOrder: index,
          })),
        },
      },
      select: { id: true, orderNo: true, reportNo: true },
    });

    await tx.labUnmatchedAccession.update({
      where: { id },
      data: {
        status: "LINKED",
        linkedOrderId: order.id,
        linkedPatientId: patient.id,
        linkedAt: new Date(),
        linkedBy: actor.id,
      },
    });

    // Archived PDFs that print this accession now belong to the same record.
    const documents = staged.reportNo
      ? await tx.labReportDocument.updateMany({
          where: { reportNo: staged.reportNo, orderId: null },
          data: { orderId: order.id, patientId: patient.id, reportDate: staged.registeredAt },
        })
      : { count: 0 };

    await writeAuditLog(tx, {
      userId: actor.id,
      action: "LAB_UNMATCHED_LINKED",
      entity: "LabUnmatchedAccession",
      entityId: staged.id,
      before: { status: staged.status, patientId: null, sourceRef: staged.sourceRef },
      after: {
        status: "LINKED",
        patientUhid: patient.uhid,
        orderNo: order.orderNo,
        documentsAttached: documents.count,
      },
    });

    return { order, patient, documentsAttached: documents.count };
  });
}
