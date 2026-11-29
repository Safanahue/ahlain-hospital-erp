"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Search } from "lucide-react";

type Candidate = { id: string; uhid: string; name: string; age: number; gender: string };

function label(candidate: Candidate) {
  return `${candidate.uhid} · ${candidate.name} · ${candidate.age} yrs · ${candidate.gender.toLowerCase()}`;
}

/**
 * Manual patient linking for a staged historical accession. The reviewer either
 * picks one of the patients the importer found, or searches the master by name,
 * UHID or phone. Nothing is linked until the button is pressed.
 */
export default function UnmatchedLinkForm({
  accessionId,
  candidates,
  canLink,
}: {
  accessionId: string;
  candidates: Candidate[];
  canLink: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(candidates.length === 1 ? candidates[0].id : "");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);

  if (!canLink) {
    return (
      <p className="text-xs text-muted-foreground">
        Linking historical accessions requires laboratory master permission.
      </p>
    );
  }

  async function search() {
    const term = query.trim();
    if (!term) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/search?q=${encodeURIComponent(term)}&limit=8`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Patient search failed");
      setResults(body.patients ?? []);
      if (!(body.patients ?? []).length) setError("No patient matches that search.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Patient search failed");
    } finally {
      setSearching(false);
    }
  }

  async function link() {
    if (!selected) {
      setError("Select the patient this report belongs to.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/laboratory/unmatched/${accessionId}/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: selected }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Could not link the accession");
      setLinked(body.order?.orderNo ?? "linked");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not link the accession");
    } finally {
      setSaving(false);
    }
  }

  if (linked) {
    return (
      <p className="text-xs font-medium text-success">
        Linked as accession {linked}. It is now in the patient&apos;s laboratory history.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {candidates.length > 0 ? (
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-muted-foreground">
            Patients sharing this name — pick the right one:
          </p>
          {candidates.map((candidate) => (
            <label key={candidate.id} className="flex items-center gap-2 text-xs text-navy">
              <input
                type="radio"
                name={`patient-${accessionId}`}
                value={candidate.id}
                checked={selected === candidate.id}
                onChange={() => setSelected(candidate.id)}
              />
              {label(candidate)}
            </label>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void search();
            }
          }}
          placeholder="Search patient by name, UHID or phone"
          className="input w-64"
        />
        <button type="button" onClick={() => void search()} disabled={searching} className="btn btn-secondary btn-sm">
          <Search className="h-3.5 w-3.5" aria-hidden />
          {searching ? "Searching…" : "Search"}
        </button>
      </div>

      {results.length > 0 ? (
        <div className="space-y-1">
          {results.map((candidate) => (
            <label key={candidate.id} className="flex items-center gap-2 text-xs text-navy">
              <input
                type="radio"
                name={`patient-${accessionId}`}
                value={candidate.id}
                checked={selected === candidate.id}
                onChange={() => setSelected(candidate.id)}
              />
              {label(candidate)}
            </label>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => void link()} disabled={saving} className="btn btn-primary btn-sm">
          <Link2 className="h-3.5 w-3.5" aria-hidden />
          {saving ? "Linking…" : "Link to this patient"}
        </button>
        {error ? <span className="text-[11px] text-danger">{error}</span> : null}
      </div>
    </div>
  );
}
