"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, X, Search, AlertTriangle } from "lucide-react";
import PatientAutocomplete, { type PatientSearchResult } from "@/modules/patients/components/PatientAutocomplete";

type DoctorOption = { id: string; name: string };
type ServiceOption = {
  id: string;
  name: string;
  code: string;
  pricePaise: number;
  category?: string | null;
};

type PresetOption = {
  id: string;
  name: string;
  parameters: { name: string }[];
};

type PickedTest = {
  testName: string;
  testCode?: string;
  department?: string;
  sampleType?: string;
  priceRupees: number;
  templateId?: string | null;
};

const DEPARTMENTS = [
  "Haematology",
  "Biochemistry",
  "Serology",
  "Urine Analysis",
  "Cytology",
  "Parasitology",
  "Blood Bank",
  "Microbiology",
  "Histopathology",
  "Other",
];

export default function NewLabOrderForm({
  doctors,
  catalogServices = [],
  presets = [],
  libraryTests = [],
}: {
  doctors: DoctorOption[];
  catalogServices?: ServiceOption[];
  presets?: PresetOption[];
  libraryTests?: { name: string; parameterCount: number }[];
}) {
  const router = useRouter();
  const [patientId, setPatientId] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<PatientSearchResult | null>(null);
  const [orderedById, setOrderedById] = useState("");
  const [picked, setPicked] = useState<PickedTest[]>([]);
  const [testQuery, setTestQuery] = useState("");
  const [zeroPriceAcknowledged, setZeroPriceAcknowledged] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("0");
  const [department, setDepartment] = useState("");
  const [priority, setPriority] = useState<"ROUTINE" | "URGENT" | "STAT">("ROUTINE");
  const [sampleType, setSampleType] = useState("");
  const [sampleId, setSampleId] = useState("");
  const [raiseInvoice, setRaiseInvoice] = useState(true);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const total = useMemo(
    () => picked.reduce((sum, test) => sum + test.priceRupees, 0),
    [picked],
  );
  const unpricedCount = useMemo(
    () => picked.filter((test) => test.priceRupees <= 0).length,
    [picked],
  );

  /** Catalogue search over test name, code and category keywords. */
  const filteredServices = useMemo(() => {
    const q = testQuery.trim().toLowerCase();
    if (!q) return catalogServices;
    return catalogServices.filter((service) =>
      [service.name, service.code, service.category ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [catalogServices, testQuery]);

  /** Best-effort link to the report preset that carries this test's parameters. */
  function presetForTest(testName: string): string | null {
    const lower = testName.trim().toLowerCase();
    const match = presets.find(
      (preset) =>
        preset.name.trim().toLowerCase() === lower ||
        lower.includes(preset.name.trim().toLowerCase()) ||
        preset.name.trim().toLowerCase().includes(lower),
    );
    return match?.id ?? null;
  }

  /** Parameters already saved for this test in the reference-range library. */
  function libraryParameterCount(testName: string): number {
    const lower = testName.trim().toLowerCase();
    const match = libraryTests.find(
      (test) =>
        test.name.trim().toLowerCase() === lower ||
        lower.includes(test.name.trim().toLowerCase()) ||
        test.name.trim().toLowerCase().includes(lower),
    );
    return match?.parameterCount ?? 0;
  }

  function toggleService(service: ServiceOption) {
    setPicked((current) => {
      const exists = current.some((test) => test.testName === service.name);
      if (exists) return current.filter((test) => test.testName !== service.name);
      return [
        ...current,
        {
          testName: service.name,
          testCode: service.code,
          department: department || service.category || undefined,
          sampleType: sampleType || undefined,
          priceRupees: Math.round(service.pricePaise) / 100,
          templateId: presetForTest(service.name),
        },
      ];
    });
    setZeroPriceAcknowledged(false);
  }

  function removeTest(testName: string) {
    setPicked((current) => current.filter((test) => test.testName !== testName));
    setZeroPriceAcknowledged(false);
  }

  function addCustom() {
    const name = customName.trim();
    if (!name) return;
    if (picked.some((test) => test.testName.toLowerCase() === name.toLowerCase())) {
      setError("That test is already on this requisition");
      return;
    }
    setPicked((current) => [
      ...current,
      {
        testName: name,
        department: department || undefined,
        sampleType: sampleType || undefined,
        priceRupees: Number(customPrice) || 0,
        templateId: presetForTest(name),
      },
    ]);
    setCustomName("");
    setCustomPrice("0");
    setZeroPriceAcknowledged(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!patientId || !orderedById || picked.length === 0) {
      setError("Select the patient, the ordering doctor and at least one test");
      return;
    }
    if (raiseInvoice && unpricedCount > 0 && !zeroPriceAcknowledged) {
      setError(
        "One or more selected tests have no configured tariff. Set the price in the Lab price list, or confirm that they are intentionally free before raising the invoice.",
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/laboratory/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId,
          orderedById,
          tests: picked.map((test) => ({
            testName: test.testName,
            testCode: test.testCode,
            department: test.department,
            sampleType: test.sampleType,
            priceRupees: test.priceRupees,
            templateId: test.templateId ?? null,
          })),
          department: department || undefined,
          priority,
          sampleType: sampleType || undefined,
          sampleId: sampleId || undefined,
          raiseInvoice,
          notes: notes || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to create lab requisition");
      }

      setSuccess(
        `Accession ${data.order?.orderNo ?? "created"}${
          data.order?.invoice?.invoiceNo ? ` · Invoice ${data.order.invoice.invoiceNo}` : ""
        }`,
      );
      setPatientId("");
      setSelectedPatient(null);
      setPicked([]);
      setTestQuery("");
      setSampleType("");
      setSampleId("");
      setNotes("");
      setZeroPriceAcknowledged(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save lab order");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <aside className="card">
      <div className="card-header">
        <h2 className="card-title">Register Laboratory Investigation</h2>
        <p className="card-subtitle">
          One accession can carry several tests; the LAB invoice is raised in the same transaction.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="lab-patient" className="field-label">
              Patient <span className="text-danger">*</span>
            </label>
            <PatientAutocomplete
              id="lab-patient"
              selectedPatient={selectedPatient}
              onSelect={(p) => {
                setSelectedPatient(p);
                setPatientId(p?.id ?? "");
              }}
              required
            />
          </div>

          <div>
            <label htmlFor="lab-doctor" className="field-label">
              Ordering Physician <span className="text-danger">*</span>
            </label>
            <select
              id="lab-doctor"
              value={orderedById}
              onChange={(e) => setOrderedById(e.target.value)}
              className="input w-full"
              required
            >
              <option value="">Select doctor…</option>
              {doctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label htmlFor="lab-department" className="field-label">
              Department
            </label>
            <select
              id="lab-department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="input w-full"
            >
              <option value="">Auto / not specified</option>
              {DEPARTMENTS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lab-priority" className="field-label">
              Priority
            </label>
            <select
              id="lab-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as "ROUTINE" | "URGENT" | "STAT")}
              className="input w-full"
            >
              <option value="ROUTINE">Routine</option>
              <option value="URGENT">Urgent</option>
              <option value="STAT">STAT</option>
            </select>
          </div>
          <div>
            <label htmlFor="lab-sample" className="field-label">
              Sample type
            </label>
            <input
              id="lab-sample"
              value={sampleType}
              onChange={(e) => setSampleType(e.target.value)}
              placeholder="Whole blood, serum, urine…"
              className="input w-full"
            />
          </div>
          <div>
            <label htmlFor="lab-sample-id" className="field-label">
              Sample / vial ID
            </label>
            <input
              id="lab-sample-id"
              value={sampleId}
              onChange={(e) => setSampleId(e.target.value)}
              placeholder="Optional barcode"
              className="input w-full"
            />
          </div>
        </div>

        <div className="rounded-lg border border-line">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-navy">
              Tests on this accession ({picked.length})
            </p>
            <p className="text-xs text-muted-foreground">
              Total ₹{total.toFixed(2)}
            </p>
          </div>

          <div className="border-b border-line px-3 py-2">
            <label htmlFor="lab-test-search" className="field-label text-xs">
              Find a test
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                id="lab-test-search"
                type="search"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder="Search by test name, code or department…"
                className="input w-full pl-9"
              />
            </div>

            <div className="mt-2 max-h-56 overflow-y-auto">
              {catalogServices.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">
                  No lab services in the price list yet — add a custom test below.
                </p>
              ) : filteredServices.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">
                  No test matches “{testQuery}”. Try another name or code, or add a custom test below.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {filteredServices.map((service) => {
                    const checked = picked.some((test) => test.testName === service.name);
                    const price = service.pricePaise / 100;
                    return (
                      <li key={service.id}>
                        <label
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs ${
                            checked ? "bg-info-bg/40" : "hover:bg-page"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleService(service)}
                              className="h-3.5 w-3.5 shrink-0"
                            />
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-navy">
                                {service.name}
                              </span>
                              <span className="block truncate text-[10px] text-muted-foreground">
                                {[service.code, service.category].filter(Boolean).join(" · ")}
                              </span>
                            </span>
                          </span>
                          <span
                            className={`shrink-0 font-mono ${
                              price > 0 ? "text-muted-foreground" : "font-semibold text-warning"
                            }`}
                          >
                            {price > 0 ? `₹${price.toFixed(2)}` : "No tariff"}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2 border-t border-line px-3 py-2">
            <div className="min-w-[180px] flex-1">
              <label htmlFor="custom-test" className="field-label">
                Other / custom test
              </label>
              <input
                id="custom-test"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. D-Dimer"
                className="input w-full"
              />
            </div>
            <div className="w-28">
              <label htmlFor="custom-price" className="field-label">
                Tariff (₹)
              </label>
              <input
                id="custom-price"
                type="number"
                min="0"
                step="0.01"
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
                className="input w-full"
              />
            </div>
            <button type="button" onClick={addCustom} className="btn btn-secondary btn-sm">
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>

          {picked.length > 0 ? (
            <ul className="divide-y divide-line border-t border-line">
              {picked.map((test) => (
                <li key={test.testName} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-navy">{test.testName}</span>
                    <span className="block text-[10px] text-muted-foreground">
                      {test.testCode ? `${test.testCode} · ` : ""}
                      {test.templateId
                        ? "Parameters: linked report preset"
                        : libraryParameterCount(test.testName) > 0
                          ? `Parameters: ${libraryParameterCount(test.testName)} in range library`
                          : "Parameters: none linked"}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span
                      className={`font-mono ${
                        test.priceRupees > 0 ? "text-muted-foreground" : "font-semibold text-warning"
                      }`}
                    >
                      {test.priceRupees > 0 ? `₹${test.priceRupees.toFixed(2)}` : "No tariff"}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeTest(test.testName)}
                      className="text-muted-foreground hover:text-danger"
                      aria-label={`Remove ${test.testName}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div>
          <label htmlFor="lab-notes" className="field-label">
            Clinical notes / instructions
          </label>
          <textarea
            id="lab-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="textarea"
            placeholder="Optional note for the laboratory"
          />
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-navy">
              <input
                type="checkbox"
                checked={raiseInvoice}
                onChange={(e) => setRaiseInvoice(e.target.checked)}
                disabled={total <= 0}
                className="h-3.5 w-3.5"
              />
              {total > 0
                ? `Raise a LAB invoice for ₹${total.toFixed(2)}`
                : "No chargeable tests — no LAB invoice will be raised"}
            </label>
            <button
              type="submit"
              disabled={submitting || !patientId || !orderedById || picked.length === 0}
              className="btn btn-primary"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {submitting ? "Registering…" : "Create Lab Requisition"}
            </button>
          </div>

          {raiseInvoice && unpricedCount > 0 ? (
            <div className="rounded-md border border-warning/40 bg-warning-bg/60 px-3 py-2 text-[11px] text-navy">
              <p className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
                <span>
                  {unpricedCount} selected test{unpricedCount === 1 ? " has" : "s have"} no
                  configured tariff. Set the price in the Lab price list before billing, or confirm
                  that they are intentionally free.
                </span>
              </p>
              <label className="mt-1.5 flex items-center gap-2 pl-5 text-[11px]">
                <input
                  type="checkbox"
                  checked={zeroPriceAcknowledged}
                  onChange={(e) => setZeroPriceAcknowledged(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                I confirm these tests are intentionally billed at ₹0.00
              </label>
            </div>
          ) : null}
        </div>

        {error ? <p className="text-xs text-danger">{error}</p> : null}
        {success ? <p className="text-xs text-success">{success}</p> : null}
      </form>
    </aside>
  );
}
