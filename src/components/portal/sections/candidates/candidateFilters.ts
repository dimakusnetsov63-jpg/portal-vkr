import { rowSearchText } from "@/lib/portal/rowSearch";
import type { Candidate } from "@/lib/supabase/candidates.types";

const searchText = rowSearchText<Candidate>(c =>
  [c.full_name, c.phone, c.telegram_tag, c.max_tag, c.external_id, c.city, c.position]);

/** Active filter state for the candidate registry. */
export interface CandidateFilters {
  /** Free-text query matched against name, phone, telegram, max, external id, city, position. */
  search: string;
  /** Exact project match; empty string means "all projects". */
  project: string;
  /** Exact stage match; empty string means "all stages". */
  stage: string;
  /** Exact position match; empty string means "all positions". */
  position: string;
  /** When false, archived candidates are excluded. */
  showArchived: boolean;
}

/**
 * Pure filtering of the candidate list. No React, no Supabase — same result as
 * the inline logic it replaces, so memoization/behaviour is unchanged.
 */
export function filterCandidates(candidates: Candidate[], filters: CandidateFilters): Candidate[] {
  const q = filters.search.trim().toLowerCase();
  return candidates.filter((c) => {
    if (!filters.showArchived && c.archived_at) return false;
    if (filters.project && c.project !== filters.project) return false;
    if (filters.stage && (c.stage ?? "") !== filters.stage) return false;
    if (filters.position && (c.position ?? "") !== filters.position) return false;
    return !q || searchText(c).includes(q);
  });
}

/** Global search uses only name, external ID and phone, in the registry's order. */
export function candidateSuggestions(candidates: Candidate[], query: string): Candidate[] {
  const q = query.trim().toLowerCase();
  const matches: Candidate[] = [];
  if (!q) return matches;
  for (const candidate of candidates) {
    if (candidate.full_name.toLowerCase().includes(q) ||
        candidate.external_id?.toLowerCase().includes(q) ||
        candidate.phone?.toLowerCase().includes(q)) {
      matches.push(candidate);
      if (matches.length === 6) break;
    }
  }
  return matches;
}
