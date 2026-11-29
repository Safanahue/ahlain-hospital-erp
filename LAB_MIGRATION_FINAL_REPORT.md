# Laboratory Module — Final Migration & Audit Report

Everything below was measured on this machine against the **local development database**
(`ahlain_erp`, PostgreSQL 5433) after the full import. Production was **not** touched,
nothing was pushed to GitHub and nothing was deployed to Render.

- Migration run: 2026-11-28
- Source of truth for results: the structured `heamatology` table, not the OCR text of the PDFs
- Importer: `scripts/import-xpertz-labs.mjs` (idempotent, dry-run by default)
- PDF linker: `scripts/relink-lab-pdfs.mjs` (dry-run by default)

---

## 1. Source files inspected

| Source | Contents found | Used for migration |
| --- | --- | --- |
| `new.zip` → `backup/mk1…mk7.mdb` | 7 Access databases, 163 tables each, identical schema | **yes** — results/registrations |
| `new.zip` → `LAB REPORTS/` | 476 PDFs | **yes** — archived verbatim |
| `new.zip` → `Email Report/` | 59 PDFs | **yes** — archived verbatim |
| `new.zip` → `Analysis/` | 7 `.xls` registers, 13 `.doc` SOPs, one 0-byte `Analysis .exe` (never executed) | **no** — third-party camp registers (B.M. Hospital 2004, LIC/Canara/ITDP 2004–2008), no Ahlain identity |
| `LabSoft.zip` | `MK.mdb`, byte-for-byte the same size/records as `mk7.mdb` | no new rows |
| `copy1.zip` | same `MK.mdb` | no new rows |
| Excel/Word in `new.zip` | monthly collection exports and vendor SOPs | no patient-level clinical data |

The seven databases are **not a progressive chain**: mk1/mk2 hold 1,048 registrations,
mk3…mk7 hold 1,008–1,028. **mk2 is the superset** and is the file that was imported;
mk7 adds nothing.

### Measured volume of mk2

| Item | Count |
| --- | ---: |
| `Registration` rows | 1,048 |
| Distinct accessions with results (`Registration` × `DepNum`) | **1,021** |
| Result lines (`heamatology`) | **13,487** |
| Patient master rows in the lab system (`patient`) | 254 |
| Accessions with a duplicate accession key | **0** |
| Date range of the source records | 2025-12 → 2026-11 |
| PDFs in the archive | **535** (535 open, 0 corrupt, 0 duplicate SHA-256) |

Departments present in the data: `BIOCHEMISTRY`, `HAEMATOLOGY`, `URINE ANALYSIS` /
`URINEANALYSIS`, `GENERAL` / `GENARAL`, `ELECTRO CARDIOGRAM`.

---

## 2. What was migrated

| Bucket | Count |
| --- | ---: |
| Accessions imported from mk2 (`XPERTZ_MK2`) | **587** |
| Accessions imported by the mk7 pilot (`XPERTZ_MK7`) | 12 |
| New accessions registered in the ERP itself | 2 |
| **Total accessions in the ERP (`LabOrder`)** | **601** |
| Test rows (`LabOrderTest`) | 1,061 |
| Result lines (`LabOrderResult`) | **8,260** |
| Duplicate `sourceRef` after import | **0** |
| Patients that now have laboratory history | 410 |
| Archived PDFs stored in PostgreSQL | **535** |
| PDFs attached to a specific accession | **63** |
| PDFs attached to a patient | 142 |

Date fidelity: imported accessions span **2025-12-31 → 2026-11-21**, each carrying the
date recorded by Xpertz. No record was re-dated to the import day.

Matching policy (all auditable through `LabOrder.sourceMatchConfidence` / `sourceMatchNote`):

| Confidence | Accessions | Rule |
| --- | ---: | --- |
| `EXACT` | 508 | identical patient name; age/sex used only to break ties |
| `NAME_AGE_SEX` | 78 | every source name word present, extra patient words are initials only, age ±2 years, same sex, exactly one candidate |
| `MANUAL` | 1 | a human picked the patient from the review queue |
| not imported (new ERP orders) | 14 | created through the module, no source record |
| staged for review | 422 pending + 1 linked | see §4 |

---

## 2a. Investigation catalogue as migrated

The source does not define a separate test dictionary; an accession carries one or more
departments (its tests), and that department's rows carry the parameters. The migrated
catalogue therefore mirrors exactly what Xpertz produced, with no invented tests or
ranges:

| Department (test) | Distinct parameters | Result lines |
| --- | ---: | ---: |
| HAEMATOLOGY | 31 | 5,972 |
| BIOCHEMISTRY | 57 | 1,768 |
| URINE ANALYSIS | 11 | 451 |
| GENARAL (source spelling of GENERAL) | 26 | 56 |
| unassigned legacy rows | 13 | 13 |
| **Total** | **138** | **8,260** |

Most frequent parameters: Haemoglobin (419), Eosinophils / MCH / Lymphocytes /
Neutrophils / Platelet Count (411 each), PCV / MCHC / MCV / Total R.B.C Count (~410).
Units and reference ranges are stored per result line exactly as recorded; missing
ranges stay `NULL`. Multi-test accessions are preserved as one `LabOrder` with one
`LabOrderTest` per department. `GENARAL`/`URINEANALYSIS` spellings are normalised in
code only, so the original text is never lost.

## 3. Module functionality verified

| Area | Status |
| --- | --- |
| `/laboratory` register — all-time by default, search by patient/UHID/phone/accession/test, status + department + date filters, pagination | working (200, 600 accessions rendered) |
| Dashboard counters — totals, awaiting sample, in progress, results entered, verified, unpaid lab bills | working (601 / 0 / 1 / 1 / 599 / 0) |
| Multi-test registration with one LAB invoice per accession (`LabOrder.invoiceId @unique`) | working (tested) |
| Sample collection / rejection, result entry, verification with audit trail | working (tested) |
| Single report page + generated PDF | working (`application/pdf`, `%PDF-`) |
| Historical reports archive `/laboratory/reports` — search, match filter, pagination, per-file download, ZIP | working (535 files) |
| Original PDF download from a patient profile | working (1.1 MB `%PDF-` served) |
| **New:** unmatched-accession review `/laboratory/unmatched` | working (422 pending) |
| **New:** manual patient linking (permission `lab.masters`, audited as `LAB_UNMATCHED_LINKED`) | working — original date, 23 result lines and reference ranges preserved |
| **New:** date-wise / filter-wise consolidated PDF `/api/laboratory/orders/pdf` | working — 49 reports merged into one PDF in 2.8 s |
| **New:** patient complete lab history PDF (`…?patientId=…`) | working |
| Patient profile tabs (Overview, OP, IP, Lab, Medicines, Billing, Timeline) | working; timeline PDF link repaired |

---

## 4. Not migrated, and why

### Held for human review — never discarded (423 staged, 422 still pending)

| Reason | Accessions | Detail |
| --- | ---: | --- |
| No patient of that name in the ERP | 306 | e.g. `SHAMZUNISA`, `SREELATHA`, `ABUL RAHMAN` — the lab system served walk-in patients who were never registered in the Ahlain master |
| Two or more patients share the name | 116 | e.g. `NAZEEMA` → `AH-INV-292`, `AH-INV-1535`; the reviewer chooses |

The 422 still-pending accessions hold **5,240 result lines**. The full review list is
exported to `docs/lab-unmatched-review.csv` (accession, report number, source name, age,
sex, doctor, department, date, result lines, reason, candidate UHIDs).

Every one of them keeps its accession number, date, doctor, department, fee and every
result line (value, unit, reference range) in `LabUnmatchedAccession`, visible on
`/laboratory/unmatched`, and can be linked to a patient in one click. Linking writes the
real accession with its original date and values and records the reviewer in the audit log.

### Archived PDFs not attached to a record (472 of 535)

393 files have neither an accession nor a patient link; the remaining 79 are linked to a
patient without a specific accession.

- **262** print a report number whose accession is still in the review queue (they will
  attach automatically when that accession is linked).
- **210** have no legible report number at all — the scans are OCR-poor. They remain
  downloadable and searchable by filename in the archive; none is guessed onto a patient.

### Data that does not exist in any source

| Gap | Evidence |
| --- | --- |
| Inpatient history | `InPatient_Details` = 0 rows in all seven databases; `Admission` = 0 in the ERP |
| OP clinical notes | Xpertz has a 6-line OP bill stub; the ERP's 9,447 OP invoices are the billing view |
| Pharmacy purchases / dispensing | every Xpertz purchase, sale and return table = 0 rows |
| Prescriptions | no prescription table in any source |
| Microbiology / histopathology cases | dictionary tables only, 0 cases |
| Analysis camp registers | different institutions (B.M. Hospital, Doctors Scan Centre, Canara Bank, LIC, ITDP), no report, no result, no Ahlain identity |

No record was invented to fill any of these. The patient profile states the empty sections
honestly instead of implying "nothing happened".

---

## 5. Schema additions (local only)

Additive; nothing existing was renamed or dropped.

- `LabUnmatchedAccession` — new table, the review queue for accessions that cannot be
  attached automatically (original payload kept verbatim).
- `LabOrder.sourceMatchConfidence`, `LabOrder.sourceMatchNote` — how and why an imported
  accession was attached to a patient.

Applied locally with `npx prisma db push`. **Not applied to production.**

---

## 6. Checks actually run

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | exit 0 |
| Production build | `npm run build` | exit 0, route `/laboratory/unmatched` present |
| Lab tests | `npx vitest run tests/wave14/lab-module.test.ts tests/wave14/lab-unmatched.test.ts tests/wave3/lab-presets.test.ts` | **17/17 pass** |
| Full suite | `npx vitest run` | **216 passed, 3 failed, 2 skipped** — the 3 are the Reception/`billing.collect` product decision described in LAB_MODULE_TEST_REPORT.md |
| Import dry run | `node scripts/import-xpertz-labs.mjs --file docs/xpertz-staging/labs-mk2.jsonl` | 586 matched, 423 staged, 0 duplicates |
| Import apply | same `--apply --confirm --report docs/xpertz-staging/import-report.json` | 586 orders, 423 staged |
| PDF relink | `node scripts/relink-lab-pdfs.mjs --apply` | 63 linked, 0 ambiguous report numbers |
| Pages | authenticated HTTP | `/laboratory` 200, `/laboratory/unmatched` 200, `/patients/<id>?tab=lab` 200 |
| PDFs | HTTP | order PDF 200 `%PDF-`; archived 1,101,215 B `%PDF-`; merged 49-report PDF 200 |

Not checked: mobile layout, click-through of every button, and any workflow against the
live Render deployment (nothing was deployed).

## 6a. Screenshots (local, admin session)

| File | Shows |
| --- | --- |
| `screenshots/laboratory-register.png` | Lab register: 601 accessions, counters, multi-test registration with tariff |
| `screenshots/laboratory-unmatched.png` | Unmatched queue: 422 accessions with source values, reason and “Link to a patient” |
| `screenshots/laboratory-reports-archive.png` | Archive: 535 PDFs, report numbers, match state, view/download, ZIP export |
| `screenshots/patient-lab-history.png` | Patient AH-INV-1635 Laboratory tab: 10 accessions, values per row, PDF/archived links |
| `screenshots/laboratory-presets.png` | Report presets & reference ranges |
| `screenshots/laboratory-order-report.png` | Printable report for an imported accession |

Captured headlessly at 1440×900 against `http://127.0.0.1:3000` with
`scripts/capture-lab-screenshots.mjs` (Playwright Core + installed Chrome; install it
with `npm i --no-save playwright-core`). Re-run it with the dev server up; it logs in
as `admin@ahlain.in` and writes all six files above.

---

## 6b. `db:seed` resets laboratory history

`prisma/seed.ts` is the development reset: it deletes lab orders, results and the
review queue before rebuilding demo data. **Do not run `npm run db:seed` against the
local database now that the history is imported** — it erases the 601 accessions,
8,260 result lines and the review queue, and the archived PDFs lose their accession
links (the PDF bytes themselves are not deleted by the seed). If a reset is ever
needed, re-run, in order:

```bash
node scripts/import-xpertz-labs.mjs --file docs/xpertz-staging/labs-mk2.jsonl --apply --confirm
node scripts/import-lab-pdfs.mjs --apply
node scripts/relink-lab-pdfs.mjs --apply
```

The seed now creates patients before appointments, and its `APPOINTMENT`/`OPV`
sequence counters point at the last seeded number, so it completes cleanly — but it is
still a destructive reset for lab data.

## 7. What still requires your decision

1. **Reception and `billing.collect`** — the permission tests say Reception must not
   collect payments; `permissions.ts` grants it. Decide which is right (one line either
   in `src/modules/auth/permissions.ts` or in the two tests).
2. **Production migration** — the same commands, run against the Render database, after a
   backup: `npx prisma db push`, then the importer `--apply --confirm`, then the PDF
   relinker and `node scripts/import-lab-pdfs.mjs --apply`. Not run, not authorised.
3. **Reviewing the 422 held accessions** — needs a person who knows the patients;
   `docs/lab-unmatched-review.csv` is the worklist.
4. **True pharmacy / IP history** — requires an export from whichever system actually ran
   the pharmacy counter and the wards; nothing in these archives contains it.
