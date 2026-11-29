# Lab Module Test Report

Evidence for the rebuilt laboratory module: automated tests, typecheck, production
build, full-suite comparison and a browser smoke check.

Environment: local development (`http://127.0.0.1:3000`), PostgreSQL 5433
(`ahlain_erp`), admin `admin@ahlain.in`.

## 1. Automated tests — targeted

| Suite | Result |
| --- | --- |
| `tests/wave14/lab-module.test.ts` | **6 / 6 pass** |
| `tests/wave3/lab-presets.test.ts` | **8 / 8 pass** |

`tests/wave14/lab-module.test.ts` (new this wave) covers:

1. registering an accession with **multiple tests** creates one `LabOrder`, one
   `LabOrderTest` per test, and **exactly one** LAB invoice in the same transaction;
2. the same accession cannot raise a second invoice (`LabOrder.invoiceId @unique`);
3. `listLabOrders` returns full history and is **not** filtered to today by default;
4. search by patient / UHID / accession / date range;
5. sample collection and sample rejection transitions;
6. result entry → verification, including the audit trail entry.

`tests/wave3/lab-presets.test.ts` (8 presets tests) still passes after the schema
additions; its teardown was updated to delete the LAB invoice created for the test
accession, so the suite leaves no residue.

## 2. Typecheck and build

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | **clean, 0 errors** |
| Production build | `npm run build` | **exit 0** |

Build output includes the new routes:

```
ƒ /laboratory                        11.8 kB   142 kB
ƒ /laboratory/[id]/report             1.15 kB  108 kB
ƒ /laboratory/reports                 784 B    119 kB
ƒ /patients/[id]                      785 B    119 kB
```

(The dev server was stopped before `next build`, because `next build` clears
`.next` and would break a running dev server.)

## 3. Full suite (regression comparison)

`npx vitest run` — **217 passed, 3 failed (220 tests, 25 files; 23 files green)**.

Three suites that previously failed now pass after fixing real defects the tests
were exposing:

| Was failing | Root cause | Fix |
| --- | --- | --- |
| `tests/wave0/seed.test.ts` (2 tests) | appointments/OP visits were seeded before patients existed (`patients[idx]` undefined); one patient record had `gender: "O-"` and no DOB; same-day appointments collided on the `(slot, doctorId)` unique key; the `OPV`/`APPOINTMENT` counters pointed at the first seeded number instead of the last | patients are created first; the malformed seeded patient row was corrected; slots staggered by 15 min; counters derived from the seeded rows |
| `tests/wave2/appointments.test.ts` | teardown deleted only tracked OP-visit ids, leaving check-in visits that blocked the patient delete (FK RESTRICT) | teardown now clears every OP visit for the test patient |
| `tests/sms-phase2.test.ts` + 3 `tests/wave7/sms.test.ts` tests | Prisma loads `.env`, so the developer's real `SMS_PROVIDER`/`SMS_API_KEY` leaked into the suite and selected Fast2SMS/Twilio instead of the mock | `tests/setup-env.ts` pins `SMS_PROVIDER=log_only` and blanks gateway credentials before Prisma is imported |
| `tests/wave7/sms.test.ts` "records a FAILED row …" | the test re-used an `entityId`/`kind` already marked SENT, so duplicate prevention correctly returned SKIPPED | the test now uses its own entity id |

The 3 remaining failures are one product decision, not a lab defect: both
`tests/wave5/permissions.test.ts` and `tests/wave7/sms.test.ts` assert that
**RECEPTION must not hold `billing.collect`**, while
`src/modules/auth/permissions.ts` grants it to RECEPTION. Aligning the code to the
agreed matrix is a one-line change, but it removes the front desk's ability to
collect payments, so it was left for an explicit decision rather than changed inside
a laboratory task. Every laboratory test passes.

## 4. Browser smoke check

Headless Chrome (Playwright Core), authenticated as admin, 1440×900:

| Check | Result |
| --- | --- |
| `/laboratory` renders | title correct; header reports **601 accessions on record**; counters 601 / 0 / 1 / 1 / 599 / 0 |
| Imported accessions visible | `XP-GP-…` rows present with historical dates and invoice column |
| Status/date filters + search | do not default to "today"; full history returned |
| `/laboratory/reports` | `Showing 1–20 of 535` archived PDFs |
| `/laboratory/unmatched` | **422** held accessions, each with its source values and a link action |
| Patient lab tab | accession and every result line render |
| New report PDF | `GET /api/laboratory/orders/[id]/pdf` → 200, `application/pdf`, 2,470 bytes, body starts `%PDF-` |
| Archived PDF | `GET /api/laboratory/reports/[id]/file` → 200, `application/pdf`, 625,163 bytes |
| Console | no errors |

## 5. Data verification after import

| Query | Result |
| --- | --- |
| `LabOrder` rows | 601 (599 historical + 2 raised in the ERP) |
| accessions with `sourceRef` | 599 |
| duplicate `sourceRef` | 0 |
| result lines | 8,260 |
| test rows | 1,061 |
| patients with lab history | 410 |
| archived PDFs | 535 (63 order-linked, 142 patient-linked) |
| staged for review | 423 (422 pending) |
| historical date preserved | `createdAt = 2025-12-31` for `XP-GP-1575-25` |
| dedupe on re-run (mk2 dry run) | every previously imported accession is skipped by `sourceRef` |

## 6. Not tested

- No test was run against production; production has not been migrated.
- The full 508-accession apply was not run — only the 12-accession pilot.
- PDF generation was not opened in a desktop PDF reader; it was verified by HTTP
  status, content type and the `%PDF-` magic bytes.
