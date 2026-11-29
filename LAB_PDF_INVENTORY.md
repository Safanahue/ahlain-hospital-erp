# Lab PDF Inventory

Inventory, validation and archive status of the historical laboratory report PDFs.

- Folders: `new/LAB REPORTS/` and `new/Email Report/`.
- Script: `scripts/audit-lab-pdfs.py`; manifest `docs/lab-pdf-manifest.json`.
- Checksum: SHA-256 per file; page count and extracted text sampled with `pypdf`.

## 1. Counts

| Metric | Value |
| --- | ---: |
| PDFs found | 535 |
| Valid (opens, ≥1 page) | 535 |
| Corrupt / unreadable | 0 |
| Empty (0 bytes or 0 pages) | 0 |
| Exact duplicate content (same SHA-256) | 0 |
| From `new/LAB REPORTS` | 476 |
| From `new/Email Report` | 59 |

The folders contain a few non-PDF entries (e.g. a file literally named ` .pdf`,
an Excel/Word artefact); those were skipped and are not part of the 535.

## 2. Content shape

Every sampled report is a one-page Ahlain Hospital letterhead:

```
Ahlain Hospital, TC 68/213(6), Kamal Eswaram, Manacaud P.O, Trivandrum-695049
Name / Age-Gender / Registration date / Reported date / Dept.No / SID No
Ref. By (doctor)          Test Description | Value | Observed | Reference Range
```

Extracted text is OCR-quality (`0/0` for `%`, `o/o` for `%`), so the PDFs are
**scans or print-to-PDF of the Xpertz report**, not digitally generated files.
Consequence: the PDF text is *not* used as the authoritative source for values —
the structured `heamatology` table is. The PDFs are the visual/legal record.

## 3. Archive and access

All 535 files are imported into PostgreSQL as `LabReportDocument` rows
(`bytes bytea`, SHA-256 unique), so they survive a Render redeploy without any
persistent disk:

| Field | Value |
| --- | --- |
| Imported rows | **535** |
| Total bytes | 669,245,399 B ≈ 638 MB (largest single file 14.4 MB) |
| Serving | `GET /api/laboratory/reports/[id]/file` — authenticated, `application/pdf` |
| Archive page | `/laboratory/reports` (search, pagination, download, ZIP export) |
| ZIP export | `GET /api/laboratory/reports/zip` — streamed, store-method ZIP built in `src/modules/shared/zip.ts` |

Re-running the importer is safe: `LabReportDocument.sha256` is `@unique`, so no
file is stored twice.

## 4. Matching to patients and orders

Two stages run: the archive importer stored every file, and `scripts/relink-lab-pdfs.mjs`
then attached files by the printed report number once accessions existed.

| Link state (current) | Files |
| --- | ---: |
| Attached to a specific accession (`orderId`) | **63** |
| Attached to a patient only (`patientId`, no order) | 142 |
| Not attached to either | **393** |
| **Total** | **535** |

`matchConfidence` still records what the PDF text alone proved at import time
(`EXACT` 33, `PATIENT_NAME` 59, `UNMATCHED` 443); the report-number relink is what
brought the order-linked count to 63.

Most remaining files print a report number whose accession is still in the review
queue (they attach automatically when that accession is linked), and the rest are
OCR-poor scans with no legible report number. They are **not** attached to a guessed
patient: they stay in the archive, searchable by filename, report number or date, and
downloadable individually or as a ZIP.

## 5. Verification performed

- 535/535 open successfully; page counts recorded in the manifest.
- Duplicate scan: 0 duplicate SHA-256 values across both folders.
- Runtime check (Playwright, admin session): `/laboratory/reports` renders
  "Showing 1–20 of 535"; a stored file returns HTTP 200,
  `Content-Type: application/pdf`, body starts `%PDF-` (625,163 bytes for the
  sampled archived file). No console errors.
