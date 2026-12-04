"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileCheck, X } from "lucide-react";
import {
  flagResult,
  formatReferenceRange,
  parseNumericResult,
  resolveRangeForPatient,
  type ReferenceRangeLike,
} from "@/modules/laboratory/ranges";

export type ResultTemplateRange = ReferenceRangeLike;

export type ResultTemplate = {
  id: string;
  name: string;
  category: string;
  parameters: {
    id: string;
    section: string;
    name: string;
    unit: string;
    dataType: "NUMERIC" | "TEXT";
    sortOrder: number;
    ranges: ResultTemplateRange[];
  }[];
};

type LibraryRange = {
  id: string;
  testName: string;
  parameterName: string;
  gender: string;
  ageGroup: string;
  minValue: number | null;
  maxValue: number | null;
  unit: string;
  displayRange: string | null;
  notes: string | null;
};

const LIBRARY_TEMPLATE_ID = "__library__";

/** Test names compared without punctuation or bracketed specimen hints. */
function normaliseTestName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sameTestName(left: string, right: string): boolean {
  const a = normaliseTestName(left);
  const b = normaliseTestName(right);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Template to preselect when the dialog opens: the order's own preset first,
 * then the test's reference-range library, then a name match. Never an
 * unrelated preset — entering a test under the wrong parameter set is worse
 * than asking the user to pick one.
 */
function chooseDefaultTemplate(
  templates: ResultTemplate[],
  library: ResultTemplate | null,
  testName: string,
  orderTemplateId?: string | null,
): string {
  const source = library ? [...templates, library] : templates;
  if (orderTemplateId && source.some((item) => item.id === orderTemplateId)) {
    return orderTemplateId;
  }
  if (library) return library.id;
  const lower = testName.trim().toLowerCase();
  const matched = source.find(
    (item) =>
      item.name.trim().toLowerCase() === lower ||
      lower.includes(item.name.trim().toLowerCase()) ||
      item.name.trim().toLowerCase().includes(lower),
  );
  return matched?.id ?? "";
}

export default function LabResultEntry({
  orderId,
  testName,
  orderTemplateId,
  patient,
  templates,
}: {
  orderId: string;
  testName: string;
  orderTemplateId?: string | null;
  patient: { age: number; gender: string };
  templates: ResultTemplate[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingRanges, setLoadingRanges] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [findings, setFindings] = useState("");
  const [libraryTemplate, setLibraryTemplate] = useState<ResultTemplate | null>(null);

  /** Presets plus, when a test has library ranges but no preset, a library view. */
  const allTemplates = useMemo(
    () => (libraryTemplate ? [...templates, libraryTemplate] : templates),
    [templates, libraryTemplate],
  );

  const defaultTemplateId = useMemo(
    () => chooseDefaultTemplate(templates, libraryTemplate, testName, orderTemplateId),
    [templates, libraryTemplate, testName, orderTemplateId],
  );

  const [templateId, setTemplateId] = useState(defaultTemplateId);
  const [values, setValues] = useState<Record<string, string>>({});

  const template = allTemplates.find((item) => item.id === templateId) ?? null;

  /**
   * Loads the test's configured parameters from the reference-range library.
   * Only existing rows are used — nothing is invented when the test has none.
   */
  async function fetchLibraryRows(search: string): Promise<LibraryRange[]> {
    const res = await fetch(`/api/laboratory/reference-ranges?${search}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data.items) ? (data.items as LibraryRange[]) : [];
  }

  async function loadLibraryParameters(): Promise<ResultTemplate | null> {
    setLoadingRanges(true);
    try {
      let rows = await fetchLibraryRows(`testName=${encodeURIComponent(testName)}`);
      if (rows.length === 0) {
        // Imported accessions often carry a longer name than the library row
        // ("Full Blood Count (FBC / CBC)" vs "Full Blood Count (FBC)"), so
        // retry on the base name and keep only rows that belong to this test.
        const base = testName.split("(")[0].trim();
        if (base && base !== testName.trim()) {
          const candidates = await fetchLibraryRows(`q=${encodeURIComponent(base)}`);
          rows = candidates.filter((row) => sameTestName(row.testName, testName));
        }
      }
      if (rows.length === 0) {
        setLibraryTemplate(null);
        return null;
      }
      const nextLibrary: ResultTemplate = {
        id: LIBRARY_TEMPLATE_ID,
        name: `Reference range library — ${testName}`,
        category: "",
        parameters: rows.map((row, index) => ({
          id: `lib-${row.id}`,
          section: "",
          name: row.parameterName,
          unit: row.unit,
          dataType: "NUMERIC",
          sortOrder: index,
          ranges: [
            {
              gender: row.gender,
              ageMinYears: null,
              ageMaxYears: null,
              minValue: row.minValue,
              maxValue: row.maxValue,
              displayRange: row.displayRange,
              notes: row.notes,
            },
          ],
        })),
      };
      setLibraryTemplate(nextLibrary);
      return nextLibrary;
    } catch {
      setLibraryTemplate(null);
      return null;
    } finally {
      setLoadingRanges(false);
    }
  }

  function reset() {
    setTemplateId(defaultTemplateId);
    setValues({});
    setFindings("");
    setError(null);
  }

  async function openDialog() {
    setOpen(true);
    setValues({});
    setFindings("");
    setError(null);
    const library = orderTemplateId ? libraryTemplate : await loadLibraryParameters();
    setTemplateId(chooseDefaultTemplate(templates, library, testName, orderTemplateId));
  }

  function rowsForEntry() {
    if (!template) return [];
    return template.parameters.map((parameter) => {
      const range = resolveRangeForPatient(parameter.ranges, patient);
      return {
        parameter,
        range,
        reference: range ? formatReferenceRange(range, parameter.unit) : "—",
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!template) {
      setError("Choose a result template first");
      return;
    }

    const missing = template.parameters.filter(
      (parameter) => !(values[parameter.id] ?? "").trim(),
    );
    if (missing.length > 0) {
      setError(`Enter a value for: ${missing.map((p) => p.name).join(", ")}`);
      return;
    }

    const isLibraryTemplate = template.id === LIBRARY_TEMPLATE_ID;
    const results = rowsForEntry().map(({ parameter, range, reference }, index) => ({
      // Library rows are not preset parameters, so the snapshot stores the
      // name/unit/range only and leaves parameterId null.
      parameterId: isLibraryTemplate ? null : parameter.id,
      section: parameter.section,
      parameterName: parameter.name,
      resultValue: values[parameter.id].trim(),
      unit: parameter.unit,
      referenceRange: reference,
      flag: flagResult(parseNumericResult(values[parameter.id]), range),
      sortOrder: parameter.sortOrder ?? index,
    }));

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/laboratory/orders/${orderId}/results`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: isLibraryTemplate ? null : template.id,
          findings,
          results,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Failed to save results");
      setOpen(false);
      reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save results");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={() => {
          reset();
          void openDialog();
        }}
        title="Enter results from a saved report template"
      >
        <FileCheck className="h-3.5 w-3.5" aria-hidden />
        Enter Results
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-navy/40 p-4">
          <div className="my-6 w-full max-w-3xl rounded-xl border border-line bg-white shadow-lg">
            <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-navy">Enter results — {testName}</h3>
                <p className="text-xs text-muted-foreground">
                  Reference ranges are resolved for this patient ({patient.age === 30 ? "—" : `${patient.age} yrs`},{" "}
                  {patient.gender.toLowerCase()}) and can be edited in presets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-page"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
              <div>
                <label className="field-label">Result template</label>
                <select
                  className="input w-full"
                  value={templateId}
                  onChange={(e) => {
                    setTemplateId(e.target.value);
                    setValues({});
                  }}
                >
                  <option value="">Select a test template…</option>
                  {allTemplates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.parameters.length} parameters)
                    </option>
                  ))}
                </select>
                {loadingRanges ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Loading configured parameters for this test…
                  </p>
                ) : null}
                {allTemplates.length === 0 ? (
                  <p className="mt-1 text-xs text-danger">
                    No template or saved parameters found. Add the test under Laboratory →
                    Lab tests & normal ranges, or create a template under Result templates.
                  </p>
                ) : null}
                {libraryTemplate ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {libraryTemplate.parameters.length} parameter
                    {libraryTemplate.parameters.length === 1 ? "" : "s"} loaded from the
                    reference range library for {testName}.
                  </p>
                ) : null}
              </div>

              {template ? (
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-page text-left text-navy">
                        <th className="px-3 py-2 font-semibold">Test description</th>
                        <th className="w-40 px-3 py-2 font-semibold">Value observed</th>
                        <th className="w-20 px-3 py-2 font-semibold">Unit</th>
                        <th className="px-3 py-2 font-semibold">Reference range</th>
                        <th className="w-14 px-3 py-2 font-semibold">Flag</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rowsForEntry().map(({ parameter, range, reference }) => {
                        const value = values[parameter.id] ?? "";
                        const flag = flagResult(parseNumericResult(value), range);
                        return (
                          <tr key={parameter.id} className="border-t border-line">
                            <td className="px-3 py-2">
                              <div className="font-medium text-navy">{parameter.name}</div>
                              {parameter.section ? (
                                <div className="text-[10px] text-muted-foreground">
                                  {parameter.section}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                className="input h-8 w-full font-mono text-xs"
                                value={value}
                                onChange={(e) =>
                                  setValues((current) => ({
                                    ...current,
                                    [parameter.id]: e.target.value,
                                  }))
                                }
                                placeholder={parameter.dataType === "TEXT" ? "Text" : "e.g. 13.8"}
                              />
                            </td>
                            <td className="px-3 py-2 font-mono text-muted-foreground">
                              {parameter.unit || "—"}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{reference}</td>
                            <td className="px-3 py-2">
                              {flag === "HIGH" ? (
                                <span className="rounded bg-danger-bg px-1.5 py-0.5 text-[10px] font-bold text-danger">
                                  HIGH
                                </span>
                              ) : flag === "LOW" ? (
                                <span className="rounded bg-info-bg px-1.5 py-0.5 text-[10px] font-bold text-info">
                                  LOW
                                </span>
                              ) : flag === "NORMAL" ? (
                                <span className="text-[10px] text-muted-foreground">—</span>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <div>
                <label className="field-label">Remarks / findings</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={findings}
                  onChange={(e) => setFindings(e.target.value)}
                  placeholder="Optional technician or pathologist remark"
                />
              </div>

              <p className="text-[11px] text-muted-foreground">
                Flags only compare the reading with the configured reference interval — they are not
                a diagnosis.
              </p>

              {error ? <p className="text-xs text-danger">{error}</p> : null}

              <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={saving || !template}
                >
                  {saving ? "Saving…" : "Save results"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
