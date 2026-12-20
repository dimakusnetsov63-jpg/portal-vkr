import { revertStaffingDemandImport } from "../supabase/staffingDemandImportsRepo";
import type { StaffingDemandImportRow } from "../supabase/staffingDemandImports.types";

export async function revertImport(importRecord: StaffingDemandImportRow): Promise<void> {
  if (!canRevertImport(importRecord)) throw new Error("Этот импорт нельзя отменить");
  await revertStaffingDemandImport(importRecord.id);
}

/** An import can be losslessly undone only if it created cards without touching any existing one — both updating and zeroing overwrite a card's previous required_count, and no "before" snapshot is kept. */
export function canRevertImport(importRecord: StaffingDemandImportRow): boolean {
  if (importRecord.status === "reverted" || importRecord.dry_run) return false;
  return importRecord.updated_rows === 0 && importRecord.zeroed_rows === 0;
}
