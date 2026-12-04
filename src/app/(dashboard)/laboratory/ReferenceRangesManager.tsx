"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { buildDisplayRange, rangeDisplayMismatch } from "@/modules/laboratory/ranges";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface LabRefRangeItem {
  id: string;
  serviceId?: string | null;
  testName: string;
  parameterName: string;
  gender: string;
  ageGroup: string;
  minValue: number | null;
  maxValue: number | null;
  unit: string;
  displayRange: string | null;
  notes?: string | null;
  category?: string | null;
  sortOrder?: number;
}

export interface LabServiceOption {
  id: string;
  name: string;
  code: string;
  pricePaise?: number | null;
  category?: string | null;
}

const CATEGORY_OPTIONS = [
  "Haematology",
  "Biochemistry",
  "Microbiology",
  "Serology",
  "Urinalysis",
  "Pathology",
  "Other",
];

const AGE_GROUPS = [
  "Neonate (0-28 days)",
  "Infant (1-12 months)",
  "Child (1-5 yrs)",
  "Child (6-12 yrs)",
  "Adolescent (13-17 yrs)",
  "Adult",
  "Elderly (65+ yrs)",
];

type Gender = "Male" | "Female" | "Both";

type NewRowPayload = {
  parameterName: string;
  unit: string;
  minValue: number | null;
  maxValue: number | null;
  displayRange: string | null;
  gender: Gender;
  ageGroup: string;
};

type TestEntry = {
  name: string;
  category: string;
  priceRupees: number | null;
  count: number;
  parameters: string[];
};

type RangeEditor = {
  id: string;
  parameterName: string;
  unit: string;
  gender: Gender;
  ageGroup: string;
  min: string;
  max: string;
  displayRange: string;
  notes: string;
};

function normalise(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function toInput(value: number | null): string {
  return value == null ? "" : String(value);
}

function toNumberOrNull(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Reads the normal range written after the unit:
 * "13 - 17", "13-17", "< 200", "> 40", "Negative", "Non-reactive".
 */
function parseRangeSpec(spec: string): {
  minValue: number | null;
  maxValue: number | null;
  displayRange: string | null;
  error: string | null;
} {
  const text = spec.trim().replace(/[–—]/g, "-");
  if (!text) return { minValue: null, maxValue: null, displayRange: null, error: null };

  let match = text.match(/^<=?\s*(-?\d+(?:\.\d+)?)$/);
  if (match) {
    return { minValue: null, maxValue: Number(match[1]), displayRange: null, error: null };
  }
  match = text.match(/^>=?\s*(-?\d+(?:\.\d+)?)$/);
  if (match) {
    return { minValue: Number(match[1]), maxValue: null, displayRange: null, error: null };
  }
  match = text.match(/^(-?\d+(?:\.\d+)?)\s*(?:-|to)\s*(-?\d+(?:\.\d+)?)$/i);
  if (match) {
    const minValue = Number(match[1]);
    const maxValue = Number(match[2]);
    if (minValue > maxValue) {
      return {
        minValue: null,
        maxValue: null,
        displayRange: null,
        error: "minimum is bigger than maximum",
      };
    }
    return { minValue, maxValue, displayRange: null, error: null };
  }
  if (/^-?\d+(\.\d+)?$/.test(text)) {
    return {
      minValue: null,
      maxValue: null,
      displayRange: null,
      error: "write a range like 13 - 17, < 200 or > 40",
    };
  }
  // Free text such as "Negative" — shown as written on the report.
  return { minValue: null, maxValue: null, displayRange: text, error: null };
}

type RowDraft = {
  key: string;
  name: string;
  unit: string;
  range: string;
  gender: Gender;
  ageGroup: string;
};

const COMMON_PARAMETER_NAMES = [
  "Haemoglobin (Hb)",
  "Total WBC Count",
  "Total RBC Count",
  "Platelet Count",
  "PCV / Haematocrit",
  "MCV",
  "MCH",
  "MCHC",
  "RDW",
  "Neutrophils",
  "Lymphocytes",
  "Monocytes",
  "Eosinophils",
  "Basophils",
  "ESR",
  "Blood Sugar (Fasting)",
  "Blood Sugar (PPBS)",
  "Blood Sugar (Random)",
  "Blood Urea",
  "Serum Creatinine",
  "Uric Acid",
  "Serum Sodium",
  "Serum Potassium",
  "Bilirubin (Total)",
  "Bilirubin (Direct)",
  "SGPT (ALT)",
  "SGOT (AST)",
  "Alkaline Phosphatase",
  "Total Protein",
  "Albumin",
  "Total Cholesterol",
  "Triglycerides",
  "HDL Cholesterol",
  "LDL Cholesterol",
  "VLDL Cholesterol",
  "TSH",
  "T3",
  "T4",
  "Urine Colour",
  "Urine Appearance",
  "Urine pH",
  "Urine Protein",
  "Urine Sugar",
  "Pus Cells",
  "Epithelial Cells",
];

const COMMON_RANGE_HINTS = [
  "13 - 17",
  "12 - 15",
  "4000 - 11000",
  "1.5 - 4.5",
  "70 - 110",
  "< 200",
  "> 40",
  "Negative",
  "Non-reactive",
  "Absent",
];

const COMMON_UNITS = [
  "g/dL",
  "mg/dL",
  "g/L",
  "/mcL",
  "10^3/µL",
  "million/µL",
  "mmol/L",
  "IU/L",
  "U/L",
  "fL",
  "pg",
  "%",
  "ratio",
  "ng/mL",
  "pg/mL",
  "sec",
  "mm/hr",
];

let rowSeed = 0;

function emptyRow(): RowDraft {
  rowSeed += 1;
  return { key: `draft-${rowSeed}`, name: "", unit: "", range: "", gender: "Both", ageGroup: "Adult" };
}

function rangeLabel(row: {
  minValue: number | null;
  maxValue: number | null;
  displayRange: string | null;
  unit: string;
}): string {
  return (
    row.displayRange?.trim() ||
    buildDisplayRange(row.minValue, row.maxValue, row.unit) ||
    "—"
  );
}

/** Test details plus one row of input boxes for every parameter. */
function BulkParametersForm({
  mode,
  initialName,
  initialCategory,
  initialPrice,
  knownTests,
  existingRows,
  saving,
  error,
  onCancel,
  onSubmit,
}: {
  mode: "new" | "add";
  initialName: string;
  initialCategory: string;
  initialPrice: string;
  knownTests: TestEntry[];
  existingRows: LabRefRangeItem[];
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (payload: {
    testName: string;
    category: string;
    priceRupees: number | null;
    createService: boolean;
    rows: NewRowPayload[];
  }) => void;
}) {
  const [testName, setTestName] = useState(initialName);
  const [category, setCategory] = useState(initialCategory);
  const [price, setPrice] = useState(initialPrice);
  const [rows, setRows] = useState<RowDraft[]>(() =>
    Array.from({ length: mode === "new" ? 3 : 1 }, emptyRow),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const parameterNames = useMemo(() => {
    const saved = existingRows.map((row) => row.parameterName);
    return [...new Set([...COMMON_PARAMETER_NAMES, ...saved])].sort((a, b) => a.localeCompare(b));
  }, [existingRows]);

  const matchingTest = useMemo(() => {
    const key = normalise(testName);
    if (!key) return null;
    return knownTests.find((test) => normalise(test.name) === key) ?? null;
  }, [knownTests, testName]);

  const duplicateKeys = useMemo(() => {
    const key = normalise(testName);
    const set = new Set<string>();
    for (const row of existingRows) {
      if (normalise(row.testName) !== key) continue;
      set.add([normalise(row.parameterName), row.gender, normalise(row.ageGroup)].join("|"));
    }
    return set;
  }, [existingRows, testName]);

  const evaluated = useMemo(() => {
    const seen = new Set<string>();
    return rows.map((row) => {
      const parsed = parseRangeSpec(row.range);
      const key = [normalise(row.name), row.gender, normalise(row.ageGroup)].join("|");
      const duplicate = Boolean(row.name.trim()) && (duplicateKeys.has(key) || seen.has(key));
      seen.add(key);
      const filled = Boolean(row.name.trim() || row.unit.trim() || row.range.trim());
      return { row, parsed, duplicate, filled };
    });
  }, [rows, duplicateKeys]);

  const filledRows = evaluated.filter((item) => item.filled);
  const readyRows = filledRows.filter(
    (item) => item.row.name.trim() && !item.parsed.error && !item.duplicate,
  );

  const priceNumber = toNumberOrNull(price);
  const needsPrice = mode === "new" && !matchingTest;
  const priceMissing = needsPrice && (price.trim() === "" || priceNumber == null);
  const canSave =
    testName.trim().length > 0 &&
    filledRows.length > 0 &&
    readyRows.length === filledRows.length &&
    !priceMissing &&
    !saving;

  function updateRow(key: string, patch: Partial<RowDraft>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRows(count: number) {
    setRows((current) => [...current, ...Array.from({ length: count }, emptyRow)]);
  }

  function removeRow(key: string) {
    setRows((current) =>
      current.length <= 1
        ? current.map((row) => (row.key === key ? emptyRow() : row))
        : current.filter((row) => row.key !== key),
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!testName.trim()) {
      setFormError("Enter the test name.");
      return;
    }
    if (filledRows.length === 0) {
      setFormError("Add at least one parameter.");
      return;
    }
    for (const [index, item] of filledRows.entries()) {
      if (!item.row.name.trim()) {
        setFormError(`Parameter ${index + 1}: choose or type the parameter name.`);
        return;
      }
      if (item.parsed.error) {
        setFormError(`Parameter ${index + 1} (${item.row.name}): ${item.parsed.error}`);
        return;
      }
      if (item.duplicate) {
        setFormError(
          `Parameter ${index + 1} (${item.row.name}) is already saved for this test with the same gender and age group.`,
        );
        return;
      }
    }
    if (priceMissing) {
      setFormError("Enter the price (₹) for the new test.");
      return;
    }
    onSubmit({
      testName: testName.trim(),
      category: category.trim(),
      priceRupees: priceNumber,
      createService: needsPrice,
      rows: filledRows.map((item) => ({
        parameterName: item.row.name.trim(),
        unit: item.row.unit.trim(),
        minValue: item.parsed.minValue,
        maxValue: item.parsed.maxValue,
        displayRange: item.parsed.displayRange,
        gender: item.row.gender,
        ageGroup: item.row.ageGroup,
      })),
    });
  }

  return (
    <form onSubmit={submit} className="border-b border-line bg-page/60 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-navy">
            {mode === "new" ? "New test" : "Add parameters"}
          </h3>
          <p className="text-xs text-muted-foreground">
            Fill one box per value — no typing needed. Press “Add parameter” for the next one and
            everything is saved together.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          Close
        </button>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-12">
        <div className="md:col-span-5">
          <label htmlFor="bulk-test-name" className="field-label text-xs">
            Test name *
          </label>
          <input
            id="bulk-test-name"
            list="lab-test-options"
            className="input w-full"
            value={testName}
            onChange={(e) => setTestName(e.target.value)}
            placeholder="e.g. LIVER FUNCTION TEST"
            required
          />
          {matchingTest ? (
            <p className="mt-1 text-[11px] text-warning">
              “{matchingTest.name}” already exists — these parameters will be added to it.
            </p>
          ) : mode === "new" ? (
            <p className="mt-1 text-[11px] text-muted-foreground">
              A new lab test will be created in the price list with this name.
            </p>
          ) : null}
        </div>

        <div className="md:col-span-4">
          <label htmlFor="bulk-category" className="field-label text-xs">
            Category
          </label>
          <select
            id="bulk-category"
            className="input w-full"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Uncategorised</option>
            {CATEGORY_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="bulk-price" className="field-label text-xs">
            Price (₹) {needsPrice ? <span className="text-danger">*</span> : null}
          </label>
          <input
            id="bulk-price"
            type="number"
            min="0"
            step="0.01"
            className="input w-full"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="e.g. 350"
          />
          {needsPrice ? (
            <p className="mt-1 text-[11px] text-muted-foreground">Required for a new test.</p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Parameters ({filledRows.length})
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => addRows(1)}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add parameter
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => addRows(5)}>
            Add 5 rows
          </button>
        </div>
      </div>

      <div className="mt-2 hidden gap-2 px-2 text-[10px] uppercase tracking-wide text-muted-foreground md:grid md:grid-cols-12">
        <span className="md:col-span-3">Parameter</span>
        <span className="md:col-span-2">Unit</span>
        <span className="md:col-span-2">Normal range</span>
        <span className="md:col-span-2">Gender</span>
        <span className="md:col-span-2">Age group</span>
        <span className="md:col-span-1" />
      </div>

      <div className="mt-1 space-y-2">
        {evaluated.map((item, index) => {
          const preview =
            buildDisplayRange(item.parsed.minValue, item.parsed.maxValue, item.row.unit) ??
            item.parsed.displayRange;
          return (
            <div
              key={item.row.key}
              className="grid items-start gap-1.5 rounded-md border border-line bg-white p-2 md:grid-cols-12"
            >
              <div className="md:col-span-3">
                <label className="text-[10px] text-muted-foreground md:hidden">
                  Parameter {index + 1}
                </label>
                <input
                  list="lab-parameter-options"
                  className="input h-8 w-full text-xs"
                  value={item.row.name}
                  onChange={(e) => updateRow(item.row.key, { name: e.target.value })}
                  placeholder="Choose or type e.g. Haemoglobin (Hb)"
                  aria-label={`Parameter ${index + 1} name`}
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] text-muted-foreground md:hidden">Unit</label>
                <input
                  list="lab-unit-options"
                  className="input h-8 w-full text-xs"
                  value={item.row.unit}
                  onChange={(e) => updateRow(item.row.key, { unit: e.target.value })}
                  placeholder="g/dL"
                  aria-label={`Parameter ${index + 1} unit`}
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] text-muted-foreground md:hidden">Normal range</label>
                <input
                  list="lab-range-options"
                  className="input h-8 w-full text-xs"
                  value={item.row.range}
                  onChange={(e) => updateRow(item.row.key, { range: e.target.value })}
                  placeholder="13 - 17 or < 200"
                  aria-label={`Parameter ${index + 1} normal range`}
                />
                {item.parsed.error ? (
                  <span className="text-[10px] text-danger">{item.parsed.error}</span>
                ) : item.duplicate ? (
                  <span className="text-[10px] text-warning">already saved for this test</span>
                ) : preview ? (
                  <span className="text-[10px] text-success">→ {preview}</span>
                ) : null}
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] text-muted-foreground md:hidden">Gender</label>
                <select
                  className="input h-8 w-full text-xs"
                  value={item.row.gender}
                  onChange={(e) => updateRow(item.row.key, { gender: e.target.value as Gender })}
                  aria-label={`Parameter ${index + 1} gender`}
                >
                  <option value="Both">Both</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] text-muted-foreground md:hidden">Age group</label>
                <select
                  className="input h-8 w-full text-xs"
                  value={item.row.ageGroup}
                  onChange={(e) => updateRow(item.row.key, { ageGroup: e.target.value })}
                  aria-label={`Parameter ${index + 1} age group`}
                >
                  {AGE_GROUPS.map((ageGroup) => (
                    <option key={ageGroup} value={ageGroup}>
                      {ageGroup}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-1">
                <span className="hidden text-[10px] text-transparent md:block">.</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm w-full"
                  onClick={() => removeRow(item.row.key)}
                  aria-label={`Remove parameter ${index + 1}`}
                  title="Remove this row"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {formError || error ? (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-bg p-2 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          {formError ?? error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="text-xs text-muted-foreground">
          {readyRows.length} parameter{readyRows.length === 1 ? "" : "s"} ready
          {filledRows.length > readyRows.length
            ? ` · ${filledRows.length - readyRows.length} need fixing`
            : ""}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!canSave}>
            <Check className="h-3.5 w-3.5" aria-hidden />
            {saving
              ? "Saving…"
              : mode === "new" && !matchingTest
                ? `Create test with ${readyRows.length} parameter${readyRows.length === 1 ? "" : "s"}`
                : `Save ${readyRows.length} parameter${readyRows.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>

      <datalist id="lab-parameter-options">
        {parameterNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="lab-unit-options">
        {COMMON_UNITS.map((unit) => (
          <option key={unit} value={unit} />
        ))}
      </datalist>
      <datalist id="lab-range-options">
        {COMMON_RANGE_HINTS.map((hint) => (
          <option key={hint} value={hint} />
        ))}
      </datalist>
    </form>
  );
}

export default function ReferenceRangesManager({
  services,
  initialRanges,
  canManage,
}: {
  services: LabServiceOption[];
  initialRanges: LabRefRangeItem[];
  canManage: boolean;
}) {
  const router = useRouter();

  const [ranges, setRanges] = useState<LabRefRangeItem[]>(initialRanges);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [selectedTest, setSelectedTest] = useState(
    () => initialRanges[0]?.testName ?? services[0]?.name ?? "",
  );

  const [newTestOpen, setNewTestOpen] = useState(false);
  const [bulkFor, setBulkFor] = useState<string | null>(null);
  const [editor, setEditor] = useState<RangeEditor | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  /** Every lab test: the price list first, then any test that only has ranges. */
  const tests = useMemo<TestEntry[]>(() => {
    const map = new Map<string, TestEntry>();
    // The clinical category (Haematology, Biochemistry…) comes from the saved
    // ranges; the service catalogue only carries the department, so it is used
    // for the price and never overwrites a clinical category.
    for (const range of ranges) {
      const entry = map.get(range.testName) ?? {
        name: range.testName,
        category: "",
        priceRupees: null,
        count: 0,
        parameters: [],
      };
      entry.count += 1;
      if (!entry.category && range.category) entry.category = range.category;
      if (!entry.parameters.includes(range.parameterName)) {
        entry.parameters.push(range.parameterName);
      }
      map.set(range.testName, entry);
    }
    for (const service of services) {
      const entry = map.get(service.name) ?? {
        name: service.name,
        category: "",
        priceRupees: null,
        count: 0,
        parameters: [],
      };
      entry.priceRupees =
        service.pricePaise == null ? null : Math.round(service.pricePaise) / 100;
      map.set(service.name, entry);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [ranges, services]);

  const categories = useMemo(() => {
    const present = [...new Set(tests.map((test) => test.category).filter(Boolean))];
    const known = CATEGORY_OPTIONS.filter((category) => present.includes(category));
    const extra = present.filter((category) => !CATEGORY_OPTIONS.includes(category));
    return [...known, ...extra];
  }, [tests]);

  const filteredTests = useMemo(() => {
    const q = normalise(query);
    return tests.filter((test) => {
      if (categoryFilter && test.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        normalise(test.name).includes(q) ||
        test.parameters.some((parameter) => normalise(parameter).includes(q))
      );
    });
  }, [tests, query, categoryFilter]);

  const activeTest = useMemo(
    () =>
      filteredTests.find((test) => test.name === selectedTest) ?? filteredTests[0] ?? null,
    [filteredTests, selectedTest],
  );

  const testRanges = useMemo(() => {
    if (!activeTest) return [];
    return ranges
      .filter((range) => range.testName === activeTest.name)
      .sort(
        (a, b) =>
          (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
          a.parameterName.localeCompare(b.parameterName) ||
          a.gender.localeCompare(b.gender) ||
          a.ageGroup.localeCompare(b.ageGroup),
      );
  }, [ranges, activeTest]);

  const totalTests = tests.filter((test) => test.count > 0).length;
  const totalParameters = new Set(ranges.map((range) => `${range.testName}::${range.parameterName}`))
    .size;

  function resetPanels() {
    setError(null);
    setNewTestOpen(false);
    setBulkFor(null);
    setEditor(null);
  }

  function startNewTest() {
    resetPanels();
    setNotice(null);
    setNewTestOpen(true);
  }

  function startAddParameters(testName: string) {
    resetPanels();
    setNotice(null);
    setSelectedTest(testName);
    setBulkFor(testName);
  }

  async function saveRows({
    testName,
    category,
    priceRupees,
    createService,
    rows,
  }: {
    testName: string;
    category: string;
    priceRupees: number | null;
    createService: boolean;
    rows: NewRowPayload[];
  }) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/laboratory/reference-ranges/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testName,
          category: category || null,
          ...(priceRupees != null ? { priceRupees } : {}),
          ...(createService ? { createService: true } : {}),
          rows,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save the parameters");

      const saved = (data.ranges ?? []) as LabRefRangeItem[];
      setRanges((current) => [...current, ...saved]);
      setSelectedTest(testName);
      resetPanels();
      setNotice(
        `Saved ${saved.length} parameter${saved.length === 1 ? "" : "s"} to ${testName}.`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save the parameters");
    } finally {
      setLoading(false);
    }
  }

  async function savePrice(testName: string, priceRupees: number) {
    const first = ranges.find((range) => range.testName === testName);
    if (!first) {
      setError("Add at least one parameter to this test before changing its price.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/laboratory/reference-ranges/${first.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceRupees }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save the price");
      setNotice(`Price of ${testName} saved as ₹${priceRupees}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save the price");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(range: LabRefRangeItem) {
    setBulkFor(null);
    setNewTestOpen(false);
    setError(null);
    setEditor({
      id: range.id,
      parameterName: range.parameterName,
      unit: range.unit,
      gender: (range.gender as Gender) ?? "Both",
      ageGroup: range.ageGroup,
      min: toInput(range.minValue),
      max: toInput(range.maxValue),
      displayRange: range.displayRange ?? "",
      notes: range.notes ?? "",
    });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editor) return;
    if (!editor.parameterName.trim()) {
      setError("Parameter name is required");
      return;
    }
    const minValue = toNumberOrNull(editor.min);
    const maxValue = toNumberOrNull(editor.max);
    if (minValue != null && maxValue != null && minValue > maxValue) {
      setError("Minimum value cannot be greater than maximum value");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/laboratory/reference-ranges/${editor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parameterName: editor.parameterName.trim(),
          gender: editor.gender,
          ageGroup: editor.ageGroup.trim() || "Adult",
          minValue,
          maxValue,
          ...(editor.unit.trim() ? { unit: editor.unit.trim() } : {}),
          displayRange: editor.displayRange.trim() || null,
          notes: editor.notes.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save the parameter");

      const saved = data.range as LabRefRangeItem;
      setRanges((current) => current.map((range) => (range.id === saved.id ? saved : range)));
      setEditor(null);
      setNotice("Parameter updated.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save the parameter");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/laboratory/reference-ranges/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete the parameter");
      }
      setRanges((current) => current.filter((range) => range.id !== id));
      setDeleteConfirmId(null);
      if (editor?.id === id) setEditor(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete the parameter");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card overflow-hidden">
      <div className="card-header flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="rounded-lg bg-info-bg p-2 text-info">
            <SlidersHorizontal className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h2 className="card-title">Lab tests &amp; normal ranges</h2>
            <p className="card-subtitle">
              {totalTests} test{totalTests === 1 ? "" : "s"} · {totalParameters} parameter
              {totalParameters === 1 ? "" : "s"} · {ranges.length} normal range
              {ranges.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        {canManage ? (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={startNewTest}
            disabled={newTestOpen}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New test
          </button>
        ) : null}
      </div>

      {notice ? (
        <p className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-success/30 bg-success-bg p-2 text-xs text-success">
          <Check className="h-4 w-4 shrink-0" aria-hidden />
          {notice}
        </p>
      ) : null}

      {error && !newTestOpen && !bulkFor ? (
        <p className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-bg p-2 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {canManage && newTestOpen ? (
        <BulkParametersForm
          mode="new"
          initialName=""
          initialCategory={categoryFilter}
          initialPrice=""
          knownTests={tests}
          existingRows={ranges}
          saving={loading}
          error={error}
          onCancel={resetPanels}
          onSubmit={saveRows}
        />
      ) : null}

      {canManage && bulkFor ? (
        <BulkParametersForm
          mode="add"
          initialName={bulkFor}
          initialCategory={tests.find((test) => test.name === bulkFor)?.category ?? ""}
          initialPrice=""
          knownTests={tests}
          existingRows={ranges}
          saving={loading}
          error={error}
          onCancel={resetPanels}
          onSubmit={saveRows}
        />
      ) : null}

      {!newTestOpen && !bulkFor ? (
        <div className="grid gap-0 border-t border-line lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Test list */}
          <div className="border-b border-line px-4 py-4 lg:border-b-0 lg:border-r">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search test or parameter"
                className="input w-full pl-9"
                aria-label="Search tests or parameters"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="input mt-2 w-full"
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>

            <div className="mt-3 max-h-[420px] overflow-y-auto rounded-md border border-line">
              {filteredTests.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">No test matches this search.</p>
              ) : (
                filteredTests.map((test) => {
                  const active = activeTest?.name === test.name;
                  return (
                    <button
                      key={test.name}
                      type="button"
                      onClick={() => {
                        setSelectedTest(test.name);
                        setEditor(null);
                        setError(null);
                      }}
                      className={`flex w-full items-center justify-between gap-2 border-b border-line px-3 py-2 text-left text-xs last:border-b-0 ${
                        active ? "bg-info-bg font-semibold text-medical" : "text-navy hover:bg-page"
                      }`}
                    >
                      <span className="truncate">{test.name}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {test.count > 0 ? `${test.count}` : "—"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Selected test */}
          <div className="px-4 py-4">
            {activeTest ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-navy">{activeTest.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {activeTest.category || "Uncategorised"} · {testRanges.length} normal range
                      {testRanges.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage ? (
                      <>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const value = toNumberOrNull(
                              (e.currentTarget.elements.namedItem("price") as HTMLInputElement).value,
                            );
                            if (value == null) {
                              setError("Enter a price in rupees");
                              return;
                            }
                            void savePrice(activeTest.name, value);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <label
                            htmlFor="test-price"
                            className="text-[11px] text-muted-foreground"
                          >
                            Price ₹
                          </label>
                          <input
                            key={`price-${activeTest.name}-${activeTest.priceRupees ?? ""}`}
                            id="test-price"
                            name="price"
                            type="number"
                            min="0"
                            step="0.01"
                            defaultValue={
                              activeTest.priceRupees == null ? "" : String(activeTest.priceRupees)
                            }
                            className="input h-8 w-24 text-xs"
                            disabled={testRanges.length === 0}
                          />
                          <button
                            type="submit"
                            className="btn btn-secondary btn-sm"
                            disabled={loading || testRanges.length === 0}
                            title={
                              testRanges.length === 0
                                ? "Add parameters before setting a price"
                                : "Save this test's price"
                            }
                          >
                            Save
                          </button>
                        </form>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => startAddParameters(activeTest.name)}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden />
                          Add parameters
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {editor ? (
                  <form
                    onSubmit={saveEdit}
                    className="mt-3 rounded-lg border border-line bg-page/60 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-navy">Edit parameter</p>
                      <button
                        type="button"
                        className="rounded-md p-1 text-muted-foreground hover:bg-page"
                        onClick={() => setEditor(null)}
                        aria-label="Close"
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                    <div className="mt-2 grid gap-2 md:grid-cols-12">
                      <div className="md:col-span-4">
                        <label htmlFor="edit-name" className="text-[10px] text-muted-foreground">
                          Parameter *
                        </label>
                        <input
                          id="edit-name"
                          className="input h-8 w-full text-xs"
                          value={editor.parameterName}
                          onChange={(e) => setEditor({ ...editor, parameterName: e.target.value })}
                          required
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label htmlFor="edit-unit" className="text-[10px] text-muted-foreground">
                          Unit
                        </label>
                        <input
                          id="edit-unit"
                          className="input h-8 w-full text-xs"
                          value={editor.unit}
                          onChange={(e) => setEditor({ ...editor, unit: e.target.value })}
                        />
                      </div>
                      <div className="md:col-span-1">
                        <label htmlFor="edit-gender" className="text-[10px] text-muted-foreground">
                          Gender
                        </label>
                        <select
                          id="edit-gender"
                          className="input h-8 w-full text-xs"
                          value={editor.gender}
                          onChange={(e) =>
                            setEditor({ ...editor, gender: e.target.value as Gender })
                          }
                        >
                          <option value="Both">Both</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label htmlFor="edit-age" className="text-[10px] text-muted-foreground">
                          Age group
                        </label>
                        <input
                          id="edit-age"
                          list="lab-age-options"
                          className="input h-8 w-full text-xs"
                          value={editor.ageGroup}
                          onChange={(e) => setEditor({ ...editor, ageGroup: e.target.value })}
                        />
                      </div>
                      <div className="md:col-span-1">
                        <label htmlFor="edit-min" className="text-[10px] text-muted-foreground">
                          Min
                        </label>
                        <input
                          id="edit-min"
                          type="number"
                          step="any"
                          className="input h-8 w-full text-xs"
                          value={editor.min}
                          onChange={(e) => setEditor({ ...editor, min: e.target.value })}
                          placeholder="—"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <label htmlFor="edit-max" className="text-[10px] text-muted-foreground">
                          Max
                        </label>
                        <input
                          id="edit-max"
                          type="number"
                          step="any"
                          className="input h-8 w-full text-xs"
                          value={editor.max}
                          onChange={(e) => setEditor({ ...editor, max: e.target.value })}
                          placeholder="—"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <span className="block text-[10px] text-transparent">.</span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm w-full"
                          onClick={() => handleDelete(editor.id)}
                          disabled={loading}
                          aria-label="Delete parameter"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                      <div className="md:col-span-6">
                        <label htmlFor="edit-display" className="text-[10px] text-muted-foreground">
                          Show on report (optional — leave blank to use min / max / unit)
                        </label>
                        <input
                          id="edit-display"
                          className="input h-8 w-full text-xs"
                          value={editor.displayRange}
                          onChange={(e) => setEditor({ ...editor, displayRange: e.target.value })}
                          placeholder={
                            buildDisplayRange(
                              toNumberOrNull(editor.min),
                              toNumberOrNull(editor.max),
                              editor.unit,
                            ) ?? "e.g. Negative"
                          }
                        />
                      </div>
                      <div className="md:col-span-6">
                        <label htmlFor="edit-notes" className="text-[10px] text-muted-foreground">
                          Note (optional)
                        </label>
                        <input
                          id="edit-notes"
                          className="input h-8 w-full text-xs"
                          value={editor.notes}
                          onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
                          placeholder="e.g. fasting sample"
                        />
                      </div>
                    </div>
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditor(null)}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                        <Check className="h-3.5 w-3.5" aria-hidden />
                        {loading ? "Saving…" : "Save changes"}
                      </button>
                    </div>
                  </form>
                ) : null}

                <div className="mt-3 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Parameter</TableHead>
                        <TableHead>Gender</TableHead>
                        <TableHead>Age group</TableHead>
                        <TableHead>Normal range</TableHead>
                        <TableHead>Unit</TableHead>
                        {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {testRanges.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={canManage ? 6 : 5} className="px-4 py-10 text-center">
                            <FlaskConical
                              className="mx-auto h-6 w-6 text-muted-foreground"
                              aria-hidden
                            />
                            <p className="mt-2 text-sm font-medium text-navy">
                              No parameters saved yet
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {canManage
                                ? "Use “Add parameters” to paste all of them in one go."
                                : "An admin can add the parameters for this test."}
                            </p>
                          </TableCell>
                        </TableRow>
                      ) : (
                        testRanges.map((row) => {
                          const mismatch = rangeDisplayMismatch(
                            row.minValue,
                            row.maxValue,
                            row.displayRange,
                          );
                          return (
                            <TableRow key={row.id} className="hover:bg-page/60">
                              <TableCell className="font-medium text-navy">
                                {row.parameterName}
                                {row.notes ? (
                                  <span className="block text-[10px] font-normal text-muted-foreground">
                                    {row.notes}
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {row.gender}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {row.ageGroup}
                              </TableCell>
                              <TableCell>
                                <span className="rounded border border-success/30 bg-success-bg px-2 py-0.5 font-mono text-xs text-success">
                                  {rangeLabel(row)}
                                </span>
                                {mismatch ? (
                                  <span
                                    className="ml-1 inline-flex items-center gap-1 rounded border border-warning/40 bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning"
                                    title="The display text does not match the minimum / maximum. Please review — nothing was changed."
                                  >
                                    <AlertTriangle className="h-3 w-3" aria-hidden />
                                    Review
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {row.unit || "—"}
                              </TableCell>
                              {canManage ? (
                                <TableCell className="text-right">
                                  {deleteConfirmId === row.id ? (
                                    <div className="flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        className="btn btn-sm bg-danger text-white"
                                        disabled={loading}
                                        onClick={() => handleDelete(row.id)}
                                      >
                                        Confirm delete
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => setDeleteConfirmId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        className="rounded-md p-1.5 text-muted-foreground hover:bg-page hover:text-navy"
                                        onClick={() => startEdit(row)}
                                        title="Edit this parameter"
                                      >
                                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                                      </button>
                                      <button
                                        type="button"
                                        className="rounded-md p-1.5 text-muted-foreground hover:bg-danger-bg hover:text-danger"
                                        onClick={() => setDeleteConfirmId(row.id)}
                                        title="Delete this parameter"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                      </button>
                                    </div>
                                  )}
                                </TableCell>
                              ) : null}
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {canManage
                  ? "No lab test yet — use “New test” to add one with all its parameters."
                  : "No lab tests configured."}
              </p>
            )}
          </div>
        </div>
      ) : null}

      <datalist id="lab-test-options">
        {tests.map((test) => (
          <option key={test.name} value={test.name} />
        ))}
      </datalist>
      <datalist id="lab-age-options">
        {AGE_GROUPS.map((ageGroup) => (
          <option key={ageGroup} value={ageGroup} />
        ))}
      </datalist>
    </section>
  );
}
