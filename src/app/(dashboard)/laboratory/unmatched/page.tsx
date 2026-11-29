import Link from "next/link";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import { requirePagePermission, getPermissionsFor } from "@/modules/auth/guards";
import {
  listUnmatchedAccessions,
  resolveCandidatePatients,
} from "@/modules/laboratory/unmatched";
import { formatDate, formatDateTime } from "@/modules/shared/datetime";
import { formatINR } from "@/modules/shared/money";
import Pagination from "@/modules/shared/components/Pagination";
import UnmatchedLinkForm from "../UnmatchedLinkForm";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type StoredResult = { parameterName?: string; resultValue?: string | number; unit?: string | null };

export default async function UnmatchedAccessionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("lab.access");
  const permissions = await getPermissionsFor(user);
  const sp = await searchParams;

  const q = first(sp.q)?.trim() ?? "";
  const reasonParam = first(sp.reason);
  const reason = reasonParam === "UNMATCHED" || reasonParam === "AMBIGUOUS" ? reasonParam : "all";
  const page = Math.max(1, Number(first(sp.page) ?? 1) || 1);

  const result = await listUnmatchedAccessions({ q, reason, page, pageSize: 20 });
  const candidatesByRow = await Promise.all(
    result.items.map((item) => resolveCandidatePatients(item.candidates)),
  );
  const canLink = permissions.has("lab.masters");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/laboratory"
            className="inline-flex items-center gap-2 text-sm font-medium text-medical hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Laboratory
          </Link>
          <h1 className="mt-2 text-xl font-bold text-navy">Unmatched historical accessions</h1>
          <p className="page-note">
            {result.pending} accession{result.pending === 1 ? "" : "s"} recovered from the Xpertz archive
            could not be attached to a patient automatically. Nothing here has been discarded — each one
            keeps its original date, tests, values, units and reference ranges until a reviewer links it.
          </p>
        </div>
      </div>

      <form method="GET" action="/laboratory/unmatched" className="card p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            <label htmlFor="q" className="field-label">
              Search
            </label>
            <input
              id="q"
              name="q"
              defaultValue={q}
              placeholder="Source name, accession number, doctor or candidate UHID"
              className="input w-full"
            />
          </div>
          <div>
            <label htmlFor="reason" className="field-label">
              Why it was held back
            </label>
            <select id="reason" name="reason" defaultValue={reason} className="input w-full">
              <option value="all">All reasons</option>
              <option value="AMBIGUOUS">Ambiguous patient match</option>
              <option value="UNMATCHED">No patient of that name</option>
            </select>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button type="submit" className="btn btn-primary btn-sm">
            Apply filters
          </button>
          <Link href="/laboratory/unmatched" className="btn btn-secondary btn-sm">
            Clear
          </Link>
        </div>
      </form>

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Accession</TableHead>
                <TableHead>Name in source archive</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Recorded results</TableHead>
                <TableHead>Held back because</TableHead>
                <TableHead className="text-right">Fee</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center">
                    <p className="text-sm font-medium text-navy">Nothing waiting for review</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Every recoverable accession has been attached to a patient.
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                result.items.map((item, index) => {
                  const stored = Array.isArray(item.results) ? (item.results as StoredResult[]) : [];
                  return (
                    <TableRow key={item.id} className="align-top hover:bg-page/50">
                      <TableCell className="whitespace-nowrap">
                        <div className="font-semibold text-medical">{item.reportNo ?? item.orderNo}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {item.registeredAt ? formatDate(item.registeredAt) : "date not recorded"}
                          {item.reportTime ? ` · ${item.reportTime.trim()}` : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-navy">{item.patientName}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.patientAge != null ? `${item.patientAge} yrs` : "age not recorded"} ·{" "}
                          {item.patientSex ?? "sex not recorded"}
                        </div>
                        {item.doctor ? (
                          <div className="text-[10px] text-muted-foreground">Ref: {item.doctor}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs text-navy">{item.department ?? "—"}</TableCell>
                      <TableCell className="max-w-[260px]">
                        <div className="space-y-0.5">
                          {stored.slice(0, 3).map((row, rowIndex) => (
                            <div key={rowIndex} className="text-[11px] text-muted-foreground">
                              <span className="text-navy">{row.parameterName}</span>:{" "}
                              <span className="font-mono">{row.resultValue}</span>
                              {row.unit ? ` ${row.unit}` : ""}
                            </div>
                          ))}
                          {stored.length > 3 ? (
                            <div className="text-[10px] text-muted-foreground">
                              +{stored.length - 3} more
                            </div>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            item.reason === "AMBIGUOUS"
                              ? "bg-warning-bg text-warning"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3" aria-hidden />
                          {item.reason === "AMBIGUOUS" ? "Two patients share the name" : "No patient match"}
                        </span>
                        {item.candidates ? (
                          <div className="mt-1 text-[10px] text-muted-foreground">{item.candidates}</div>
                        ) : null}
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] font-medium text-medical">
                            Link to a patient
                          </summary>
                          <div className="mt-2">
                            <UnmatchedLinkForm
                              accessionId={item.id}
                              candidates={candidatesByRow[index].map((candidate) => ({
                                id: candidate.id,
                                uhid: candidate.uhid,
                                name: candidate.name,
                                age: candidate.age,
                                gender: candidate.gender,
                              }))}
                              canLink={canLink}
                            />
                          </div>
                        </details>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right text-xs text-navy">
                        {formatINR(item.amountPaise)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        <Pagination
          basePath="/laboratory/unmatched"
          query={{ q: q || undefined, reason: reason !== "all" ? reason : undefined }}
          page={result.page}
          totalPages={result.totalPages}
          total={result.total}
          pageSize={result.pageSize}
        />
      </section>

      <p className="text-[11px] text-muted-foreground">
        Linked accessions keep their original source reference, so re-importing the archives can never
        duplicate them. The last reviewed record was stamped with the reviewer&apos;s account and appears
        in the audit log as <span className="font-mono">LAB_UNMATCHED_LINKED</span>.
      </p>
    </div>
  );
}
