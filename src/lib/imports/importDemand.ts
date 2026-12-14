import { areaFor, snapshots, type Item } from "../portal/lavkaData";
import { readWorkbook } from "./excel/readWorkbook";
import { getParserByKey } from "./parsers/parserRegistry";
import { validateRow } from "./validateRow";
import type { DemandImportRow, ImportMode, ImportReport } from "./types";
import { getImportConfigForProject } from "../supabase/projectImportConfigsRepo";
import { createImportRecord } from "../supabase/staffingDemandImportsRepo";
import {
  bulkInsertAddressesFromImport,
  bulkUpdateAddressesFromImport,
  listActiveAddressesForProject,
} from "../supabase/addressesRepo";
import {
  aggregateByObject,
  objectKey,
  planAddressWrites,
  type ImportedObject,
} from "./addressPlan";
import { buildHistoryRows } from "./demandHistoryPlan";
import { upsertAddressDemandHistory } from "../supabase/addressDemandHistoryRepo";

/** Everything importDemand() needs from the caller — the UI supplies the file/mode/dryRun choices, and the already-loaded candidate_list_options dictionaries and current-user identity, so this module never talks to those directly. */
export type ImportDemandInput = {
  project: string;
  file: File;
  mode: ImportMode;
  dryRun: boolean;
  /** Введена пользователем в форме импорта — не читается из файла, даже если у парсера есть своя колонка даты (см. docs/requirements/addresses.md). Это дата снимка потребности, который пишется в address_demand_history. */
  demandDate: string;
  knownCities: readonly string[];
  knownPositions: readonly string[];
  actor: { id: string; login: string };
};

const CHUNK_SIZE = 1000;

/** Yields control back to the event loop between chunks so a 10k-row file doesn't block the UI thread — ТЗ §"Требования к производительности". */
function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Orchestrates one Excel import end to end: read workbook → run the
 * project's registered parser → validate every row → aggregate into one
 * entry per staffing object → (dry-run: stop here) → match against existing
 * address cards → create/update them → record history.
 *
 * The result of an import is rows in **public.addresses** («Адреса»), not in
 * public.staffing_demand: one card per (project, city, full_address,
 * position), with `required_count` = how many people that object needs. For
 * ticket-shaped sources like «Яндекс Лавка» one open ticket = one required
 * person, so several tickets on the same object/position are summed. The
 * ticket's own date is deliberately not part of the key — an address card
 * has no date dimension (see docs/requirements/addresses.md).
 *
 * Never throws for row-level problems — those surface as `report.errors`;
 * it only throws for structural failures (unreadable file, no parser
 * configured, DB error) that abort the whole import.
 */
export async function importDemand(
  input: ImportDemandInput,
): Promise<ImportReport> {
  const startedAt = Date.now();
  const config = await getImportConfigForProject(input.project);
  const parser = getParserByKey(config.parser_key);

  const workbook = await readWorkbook(input.file);
  if (!parser.canParse(workbook, config.column_mapping)) {
    throw new Error(
      `Файл не соответствует ожидаемому формату проекта «${input.project}»`,
    );
  }

  const extracted = parser.extractRows(
    workbook,
    config.column_mapping,
    input.project,
  );
  const rows: DemandImportRow[] = [];
  const isLavka =
    input.project === "Яндекс Лавка" && parser.parserKey === "lavka_v1";
  const meta = new Map<
    DemandImportRow,
    NonNullable<(typeof extracted.rows)[number]["lavka"]> & { line: number }
  >();
  const errors = [...extracted.errors];

  for (let i = 0; i < extracted.rows.length; i += CHUNK_SIZE) {
    const chunk = extracted.rows.slice(i, i + CHUNK_SIZE);
    for (const raw of chunk) {
      const result = validateRow(raw, input.knownCities, input.knownPositions);
      if ("error" in result) {
        errors.push(result.error);
        continue;
      }
      // Карточка адреса не может существовать без адреса (full_address NOT
      // NULL) — в отличие от строки матрицы «Потребность», где адрес был
      // необязателен.
      if (!result.row.address) {
        errors.push({
          rowNumber: raw.rowNumber,
          reason: "Не указан адрес — карточку объекта создать не из чего",
        });
        continue;
      }
      if (isLavka && raw.lavka) {
        if (raw.lavka.sourceDate && raw.lavka.sourceDate !== input.demandDate)
          throw new Error(
            "Дата выгрузки отличается от выбранной. Загружайте один день за раз.",
          );
        meta.set(result.row, { ...raw.lavka, line: raw.rowNumber });
      }
      rows.push(result.row);
    }
    if (i + CHUNK_SIZE < extracted.rows.length) await yieldToUi();
  }

  const warnings: string[] = [];
  let objects: ImportedObject[] = rows.map((row) => ({
    project: row.project,
    city: row.city,
    position: row.position,
    address: row.address!,
    required: row.demand,
    conditions: row.conditions,
  }));

  // В режиме «Синхронизировать» карточки нужны всегда — даже если из файла
  // не пришло ни одного объекта, ведь именно тогда обнулять придётся всё.
  const needsExistingCards = objects.length > 0 || input.mode === "sync";
  const existingCards = needsExistingCards
    ? await listActiveAddressesForProject(input.project)
    : [];
  const observations = new Map<string, Item[]>();
  const aliases = new Map<string, Set<string>>();
  if (isLavka) {
    if (!rows.length || (errors.length && input.mode === "sync"))
      throw new Error(
        "Проверьте строки выгрузки. Синхронизация неполного файла остановлена.",
      );
    const norm = (value: string) =>
      value.toLowerCase().trim().replace(/ё/g, "е").replace(/\s+/g, " ");
    const names = new Map<string, Set<string>>();
    const districts = new Map<string, string>();
    for (const card of existingCards) {
      for (const value of [card.full_address, ...(card.lavka_aliases || [])]) {
        const id = norm(card.city + "|" + value);
        const addresses = names.get(id) ?? new Set<string>();
        addresses.add(card.full_address);
        names.set(id, addresses);
      }
      if (card.district) districts.set(card.full_address, card.district);
    }
    const tickets = new Map<string, string>();
    const prior = new Map<string, number>();
    if (input.mode === "add") {
      for (const old of await snapshots(
        new AbortController().signal,
        input.demandDate,
      )) {
        const key = objectKey(input.project, old.city, old.job, old.address);
        prior.set(key, old.count);
        observations.set(key, [...old.items]);
        for (const item of old.items) if (item.key) tickets.set(item.key, key);
      }
    }
    const before = new Set(tickets.keys());
    for (const row of rows) {
      const extra = meta.get(row);
      const raw = row.address!;
      const candidates = names.get(norm(row.city + "|" + raw));
      const standard = extra?.standard;
      const canonical = standard && names.get(norm(row.city + "|" + standard));
      const address =
        canonical && canonical.size === 1
          ? [...canonical][0]
          : candidates?.size === 1
            ? [...candidates][0]
            : standard || raw;
      row.address = address;
      const key = objectKey(row.project, row.city, row.position, address);
      const variants = aliases.get(key) ?? new Set<string>();
      variants.add(raw);
      if (standard) variants.add(standard);
      aliases.set(key, variants);
      const ticket = extra?.key || "";
      if (ticket && tickets.has(ticket)) {
        if (tickets.get(ticket) !== key)
          throw new Error(
            "Один LPD указан для разных адресов или должностей: " + ticket,
          );
        row.demand = 0;
        if (before.has(ticket)) continue;
      } else if (ticket) {
        tickets.set(ticket, key);
        row.demand = 1;
      }
      const items = observations.get(key) ?? [];
      const district = extra?.district || districts.get(address) || "";
      items.push({
        key: ticket,
        district,
        area: areaFor(address, district),
        schedule: extra?.schedule || row.conditions.scheduleType || "",
        metro: row.conditions.metro || "",
        file: input.file.name,
        line: extra?.line || 0,
      });
      observations.set(key, items);
    }
    objects = aggregateByObject(rows);
    if (input.mode === "add")
      for (const obj of objects)
        obj.required +=
          prior.get(
            objectKey(obj.project, obj.city, obj.position, obj.address),
          ) ?? 0;
  }
  const plan = planAddressWrites(
    objects,
    existingCards,
    isLavka && input.mode === "add" ? "replace" : input.mode,
    input.project,
  );
  if (isLavka) {
    for (const card of plan.creates) {
      const key = objectKey(
        card.project,
        card.city,
        card.position || "",
        card.full_address,
      );
      card.lavka_aliases = [...(aliases.get(key) ?? [])];
      card.district = observations.get(key)?.[0]?.district || null;
    }
  }

  if (plan.skippedManual > 0) {
    warnings.push(
      `${plan.skippedManual} карточек(и) проекта не обнулены: они заведены вручную, а не импортом — файл для них не источник истины. При необходимости поправьте «Требуется» в карточке адреса`,
    );
  }

  const report: ImportReport = {
    fileName: input.file.name,
    project: input.project,
    parserKey: parser.parserKey,
    parserVersion: config.version,
    mode: input.mode,
    dryRun: input.dryRun,
    totalRows: extracted.rows.length,
    importedRows: rows.length,
    errorRows: errors.length,
    newRows: plan.creates.length,
    updatedRows: plan.updates.length,
    zeroedRows: plan.zeroes.length,
    durationMs: Date.now() - startedAt,
    errors,
    warnings,
    preview: plan.preview,
    demandDate: input.demandDate,
    importId: null,
  };

  if (input.dryRun) return report;

  const record = await createImportRecord({
    created_by: input.actor.id,
    created_by_login: input.actor.login,
    project: input.project,
    parser_key: parser.parserKey,
    parser_version: config.version,
    file_name: input.file.name,
    mode: input.mode,
    dry_run: false,
    demand_date: input.demandDate,
    total_rows: report.totalRows,
    imported_rows: report.importedRows,
    error_rows: report.errorRows,
    new_rows: report.newRows,
    updated_rows: report.updatedRows,
    zeroed_rows: report.zeroedRows,
    status:
      errors.length === 0
        ? "success"
        : rows.length === 0
          ? "failed"
          : "partial",
    duration_ms: report.durationMs,
    error_log: errors,
    warnings,
  });

  const insertedCards = await bulkInsertAddressesFromImport(
    plan.creates,
    record.id,
  );
  await bulkUpdateAddressesFromImport([...plan.updates, ...plan.zeroes]);

  // Снимок потребности на выбранную дату — независимо от того, попал ли
  // объект в creates/updates/zeroes. staffing_demand_effective() пересчитает
  // сумму из этого журнала на следующем чтении «Потребности», без
  // отдельного шага агрегации здесь (см. docs/requirements/addresses.md).
  const historyRows = buildHistoryRows(
    plan.preview,
    existingCards,
    insertedCards,
    input.demandDate,
    record.id,
  );
  if (isLavka && historyRows.length !== plan.preview.length)
    throw new Error("Не все карточки сопоставлены с историей.");
  await upsertAddressDemandHistory(
    isLavka
      ? historyRows.map((row, i) => {
          const preview = plan.preview[i];
          const key = objectKey(
            row.project,
            row.city,
            row.position,
            preview.address,
          );
          return { ...row, lavka_items: observations.get(key) ?? [] };
        })
      : historyRows,
  );

  return { ...report, importId: record.id };
}
