import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/modules/shared/api";
import { createReferenceRangeBatch } from "@/modules/laboratory/service";

const stamp = Date.now();
const TEST_NAME = `Batch Panel ${stamp}`;

let admin: User;
const createdServiceIds: string[] = [];

beforeAll(async () => {
  const hash = bcrypt.hashSync("test-password", 4);
  admin = await prisma.user.create({
    data: {
      name: "Batch Admin",
      email: `wave3-batch-admin-${stamp}@ahlain.test`,
      passwordHash: hash,
      role: "ADMIN",
    },
  });
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { userId: admin.id } });
  await prisma.labReferenceRange.deleteMany({ where: { testName: TEST_NAME } });
  if (createdServiceIds.length > 0) {
    await prisma.serviceCatalog.deleteMany({ where: { id: { in: createdServiceIds } } });
  }
  await prisma.user.delete({ where: { id: admin.id } });
});

describe("Reference range library — multi-parameter save", () => {
  it("saves several parameters against one test with its tariff", async () => {
    const ranges = await createReferenceRangeBatch(
      {
        testName: TEST_NAME,
        category: "Haematology",
        priceRupees: 350,
        createService: true,
        rows: [
          { parameterName: "Haemoglobin", unit: "g/dL", gender: "Both", ageGroup: "Adult", minValue: 13, maxValue: 17 },
          { parameterName: "WBC", unit: "/mcL", gender: "Both", ageGroup: "Adult", minValue: 4000, maxValue: 11000 },
          { parameterName: "Platelets", unit: "/mcL", gender: "Both", ageGroup: "Adult", minValue: 150000, maxValue: 450000 },
        ],
      },
      admin,
    );

    expect(ranges).toHaveLength(3);

    const service = await prisma.serviceCatalog.findFirst({
      where: { name: TEST_NAME, department: "LAB" },
    });
    expect(service?.pricePaise).toBe(35000);
    if (service) createdServiceIds.push(service.id);

    const saved = await prisma.labReferenceRange.findMany({ where: { testName: TEST_NAME } });
    expect(saved).toHaveLength(3);
    expect(new Set(saved.map((row) => row.testName))).toEqual(new Set([TEST_NAME]));
    expect(saved.every((row) => row.serviceId === service?.id)).toBe(true);
    expect(saved.find((row) => row.parameterName === "Haemoglobin")?.displayRange).toBe(
      "13 - 17 g/dL",
    );
  });

  it("rejects a duplicate parameter for the same gender and age group", async () => {
    await expect(
      createReferenceRangeBatch(
        {
          testName: TEST_NAME,
          rows: [
            { parameterName: "haemoglobin", unit: "g/dL", gender: "Both", ageGroup: "Adult", minValue: 12, maxValue: 16 },
          ],
        },
        admin,
      ),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("does not change an existing tariff when no price is supplied", async () => {
    await createReferenceRangeBatch(
      {
        testName: TEST_NAME,
        rows: [
          { parameterName: "Haematocrit", unit: "%", gender: "Both", ageGroup: "Adult", minValue: 40, maxValue: 50 },
        ],
      },
      admin,
    );

    const service = await prisma.serviceCatalog.findFirst({
      where: { name: TEST_NAME, department: "LAB" },
    });
    expect(service?.pricePaise).toBe(35000);
  });
});
