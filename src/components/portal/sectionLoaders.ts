import type { PortalPage } from "@/lib/portal/types";

// Warm code only. Fetching rows stays behind the section's access check.
export const sectionLoaders = {
  demand: () => import("./sections/demand/DemandSection").then(m => m.DemandSection),
  analytics: () => import("./sections/AnalyticsSection").then(m => m.AnalyticsSection),
  rates: () => import("./sections/rates/RatesSection").then(m => m.RatesSection),
  candidates: () => import("./sections/candidates/CandidatesSection").then(m => m.CandidatesSection),
};

export function warmSection(page: PortalPage) {
  if (typeof window === "undefined") return;
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
  // The Excel importer depends on a browser-only entry point.
  if (page === "addresses") {
    void import("./sections/addresses/AddressesSection").catch(() => undefined);
    return;
  }
  if (!Object.hasOwn(sectionLoaders, page)) return;
  // A speculative load must not surface an unhandled rejection on a slow network.
  void sectionLoaders[page as keyof typeof sectionLoaders]().catch(() => undefined);
}
