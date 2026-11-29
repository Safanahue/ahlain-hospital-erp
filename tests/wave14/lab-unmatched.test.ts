import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import type { Patient, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  linkUnmatchedAccession,
  listUnmatchedAccessions,
} from "@/modules/laboratory/unmatched";

const stamp = Date.now();
const sourceRef = `xpertz:test-${stamp}`;

let admin: User;
let patient: Patient;
let stagedId: string;

beforeAll(async () => {
  admin = await prisma.user.create({
    data: {
      name: "Unmatched Review Admin",
      email: `wave14-unmatched-${stamp}@ahlain.test`,
      passwordHash: bcrypt.hashSync("test-password", 4),
      role: "ADMIN",
    },
  });
  patient = await prisma.patient.create({
    data: {
      uhid: `AH-UNMATCH-${stamp}`,
      name: "Unmatched Review Patient",
      phone: "9000000101",
      age: 40,
      gender: "FEMALE",
    },
  });

  const staged = await prisma.labUnmatchedAccession.create({
    data: {
      sourceRef,
      sourceSystem: "XPERTZ_TEST",
      orderNo: `XP-TEST-${stamp}`,
      reportNo: `GP-TEST-${stamp}`,
      patientName: "Review Test Name",
      patientAge: 40,
      patientSex: "F",
      doctor: "Dr. Reviewer",
      department: "HAEMATOLOGY",
      departments: ["HAEMATOLOGY"],
      amountPaise: 2000,
      registeredAt: new Date("2026-02-03T00:00:00.000Z"),
      reportTime: "10:15 AM",
      resultCount: 1,
      results: [
        { parameterName: "Haemoglobin", resultValue: "12", unit: "g/dl", referenceRange: "12 - 16" },
      ],
      reason: "AMBIGUOUS",
      candidates: "AH-TEST-1, AH-TEST-2",
    },
  });
  stagedId = staged.id;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { userId: admin.id } });
  await prisma.labOrder.deleteMany({ where: { sourceRef } });
  await prisma.labUnmatchedAccession.deleteMany({ where: { sourceRef } });
  await prisma.patient.deleteMany({ where: { id: patient.id } });
  await prisma.user.deleteMany({ where: { id: admin.id } });
});

describe("Unmatched historical accessions", () => {
  it("keeps the accession visible for review instead of discarding it", async () => {
    const result = await listUnmatchedAccessions({ q: `GP-TEST-${stamp}` });
    const row = result.items.find((item) => item.id === stagedId);
    expect(row).toBeDefined();
    expect(row?.reason).toBe("AMBIGUOUS");
    expect(row?.resultCount).toBe(1);
  });

  it("links it to a patient with its original date, values and reference range", async () => {
    const { order } = await linkUnmatchedAccession(stagedId, patient.id, admin);

    const stored = await prisma.labOrder.findUnique({
      where: { id: order.id },
      include: { results: true, tests: true },
    });

    expect(stored?.patientId).toBe(patient.id);
    expect(stored?.status).toBe("VERIFIED");
    expect(stored?.createdAt.toISOString().slice(0, 10)).toBe("2026-02-03");
    expect(stored?.sourceMatchConfidence).toBe("MANUAL");
    expect(stored?.tests[0]?.testName).toBe("HAEMATOLOGY");
    expect(stored?.results[0]?.resultValue).toBe("12");
    expect(stored?.results[0]?.referenceRange).toBe("12 - 16");

    const staged = await prisma.labUnmatchedAccession.findUnique({ where: { id: stagedId } });
    expect(staged?.status).toBe("LINKED");
    expect(staged?.linkedOrderId).toBe(order.id);
  });

  it("refuses to link the same accession twice", async () => {
    await expect(linkUnmatchedAccession(stagedId, patient.id, admin)).rejects.toThrow(
      /already been linked/i,
    );
  });
});
