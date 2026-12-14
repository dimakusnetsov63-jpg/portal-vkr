"use client";

import { useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { Combobox } from "@/components/portal/ui/Combobox";
import { Modal } from "@/components/portal/ui/Modal";
import modal from "@/components/portal/ui/Modal.module.css";
import primitives from "@/components/portal/ui/primitives.module.css";
import { activeListOptions } from "@/lib/portal/candidateOptions";
import { toIsoDate } from "@/lib/portal/demandWindow";
import type { ImportMode, ImportPreviewAction, ImportPreviewRow, ImportReport } from "@/lib/imports/types";

const MODE_HINTS: Record<ImportMode, string> = {
  replace:
    "«Требуется» у совпавших объектов будет перезаписано числом из файла. Объекты, которых в файле нет, останутся как есть — их числа из прошлых выгрузок сохранятся, и общая потребность будет больше той, что в этом файле. Выбирайте, если файл покрывает только часть проекта.",
  add: "Число из файла прибавится к текущему «Требуется» совпавших объектов — потребность станет больше, чем строк в файле. Объекты, которых в файле нет, останутся как есть.",
  sync:
    "ОСТОРОЖНО: файл должен покрывать проект ЦЕЛИКОМ — все города и все должности сразу. Обнулит «Требуется» у всех объектов проекта, которых в файле нет: срез по одному городу или одной должности обнулит всё остальное. Нужен, когда укомплектованный объект пропадает из выгрузки и иначе навсегда сохраняет старое число. Карточки, заведённые вручную, не затрагиваются. Обязательно сначала нажмите «Проверить» и посмотрите на число обнуляемых объектов.",
};

/**
 * 3-шаговая загрузка потребности из Excel: выбор проекта+файла → предпросмотр
 * (с обязательной проверкой "Проверить" перед реальным импортом) → финальный
 * отчёт. Парсер и маппинг колонок определяются project_import_configs на
 * сервере (importDemand.ts) — эта модалка не знает, какой именно парсер
 * используется.
 *
 * `importDemand` подгружается динамически — это единственная в портале
 * дорога к `exceljs`, а он вместе с `jszip` весит 1,5 МБ из 2,2 МБ всей
 * статики. Статический импорт здесь клал парсер xlsx в общий бандл, и его
 * качал каждый, кто просто открыл портал: модалка живёт в «Адресах»,
 * «Адреса» — в `PortalApp`, а разделы там тоже импортируются статически.
 * Теперь он приезжает в момент, когда пользователь действительно нажал
 * «Проверить» или «Импортировать» — то есть у двух ролей из шести и только
 * при реальной загрузке файла.
 *
 * Тип `ImportReport` и остальные импортируются обычным `import type` — типы
 * стираются при сборке и в бандл ничего не тянут.
 */
export function ImportDemandModal({ onClose }: { onClose: () => void }) {
  const { pushToast, listOptions, currentUser, refreshAddresses } = usePortal();
  const [project, setProject] = useState("");
  const [file, setFile] = useState<File | null>(null);
  // «Заменить» по умолчанию. «Синхронизировать» побывало дефолтом ровно один
  // день и было отозвано после реального инцидента 05.10.2026: выгрузки этого
  // проекта приходят срезами («Выгрузка КЛД», «СПБ_22.09_сборщики»), а sync
  // считает файл истиной по ВСЕМУ проекту — срез из 47 строк обнулил 468
  // карточек, включая кладовщиков, загруженных получасом раньше. Пока
  // обнуление не научится ограничиваться теми (город, должность), которые файл
  // реально покрывает, дефолтом должен быть режим, который не трогает ничего
  // за пределами файла.
  const [mode, setMode] = useState<ImportMode>("replace");
  // Дата потребности — вводится вручную, не читается из файла (даже если
  // у формата проекта есть своя колонка с датой, как у «Обновлено» Лавки):
  // это дата снимка в address_demand_history, а не дата из Excel.
  const [demandDate, setDemandDate] = useState(() => toIsoDate(new Date()));
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | null>(null);

  const projectOptions = activeListOptions(listOptions, "project").map((o) => o.value);
  const knownCities = activeListOptions(listOptions, "city").map((o) => o.value);
  const knownPositions = activeListOptions(listOptions, "position").map((o) => o.value);

  async function runImport(dryRun: boolean) {
    if (!project || !file || !demandDate) return;
    setBusy(dryRun ? "check" : "import");
    try {
      // Сеть на этой строке: первый вызов за сессию докачивает чанк с
      // парсером. Кнопка уже в состоянии «Проверка…»/«Импорт…», поэтому
      // отдельного индикатора загрузки кода не нужно. Ошибку сети здесь
      // ловит тот же catch, что и ошибки разбора файла.
      const { importDemand } = await import("@/lib/imports/importDemand");
      const result = await importDemand({
        project,
        file,
        mode,
        dryRun,
        demandDate,
        knownCities,
        knownPositions,
        actor: { id: currentUser.id, login: currentUser.login },
      });
      setReport(result);
      if (dryRun) {
        pushToast("Проверка завершена — данные не записаны в базу");
      } else {
        pushToast("Импорт завершён");
        // Импорт создаёт/обновляет карточки в public.addresses — перечитываем
        // список, чтобы новые объекты появились в таблице без перезагрузки
        // страницы.
        await refreshAddresses();
      }
    } catch (e) {
      pushToast(toErrorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  const step = report ? "report" : "upload";

  return (
    <Modal open onClose={onClose} title="Загрузить потребность" wide>
      {step === "upload" && (
        <>
          <div className={primitives.fieldRow}>
            <div className={primitives.field}>
              <label>Проект</label>
              <Combobox
                value={project}
                onChange={(v) => {
                  setProject(v);
                  setFile(null);
                }}
                options={projectOptions}
              />
            </div>
            <div className={primitives.field}>
              <label>Файл (.xlsx, .xls)</label>
              <input
                type="file"
                accept=".xlsx,.xls"
                disabled={!project}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              {file && <span className={modal.modalNote}>{file.name}</span>}
            </div>
            <div className={primitives.field}>
              <label>Дата потребности</label>
              <input type="date" value={demandDate} onChange={(e) => setDemandDate(e.target.value)} />
            </div>
          </div>

          <p className={modal.modalNote}>
            Дата вводится вручную и не читается из файла — на неё будет записан снимок потребности по каждому
            объекту, даже если в выгрузке есть своя колонка с датой.
          </p>

          <div className={primitives.field}>
            <label>Режим импорта</label>
            <div className={`${primitives.pillTabs} ${primitives.pillTabsInline}`}>
              <button
                className={`${primitives.pillTabButton} ${mode === "replace" ? primitives.pillTabButtonActive : ""}`}
                onClick={() => setMode("replace")}
              >
                Заменить
              </button>
              <button
                className={`${primitives.pillTabButton} ${mode === "add" ? primitives.pillTabButtonActive : ""}`}
                onClick={() => setMode("add")}
              >
                Добавить
              </button>
              <button
                className={`${primitives.pillTabButton} ${mode === "sync" ? primitives.pillTabButtonActive : ""}`}
                onClick={() => setMode("sync")}
              >
                Синхронизировать
              </button>
            </div>
          </div>

          <p className={modal.modalNote}>{MODE_HINTS[mode]}</p>

          <p className={modal.modalNote}>
            Формат каждого проекта определяется в Настройках. Нажмите «Проверить» — данные будут разобраны и
            провалидированы, но не записаны в базу; это можно повторять сколько угодно раз перед реальной загрузкой.
          </p>

          <div className={modal.modalFoot}>
            <Button onClick={onClose}>Отмена</Button>
            <Button disabled={!project || !file || !demandDate || busy !== null} onClick={() => runImport(true)}>
              {busy === "check" ? "Проверка…" : "Проверить"}
            </Button>
            <p className={modal.modalNote}>Сначала нажмите «Проверить файл». Запись в базу выполняется только после просмотра предпросмотра и нажатия «Подтвердить импорт».</p>
          </div>
        </>
      )}

      {step === "report" && report && <ImportReportView report={report} onBack={() => setReport(null)} onClose={onClose} onConfirm={() => runImport(false)} />}
    </Modal>
  );
}

function ImportReportView({ report, onBack, onClose, onConfirm }: { report: ImportReport; onBack: () => void; onClose: () => void; onConfirm: () => void }) {
  return (
    <>
      <div className={primitives.fieldRow}>
        <Stat label="Дата потребности" value={formatDemandDate(report.demandDate)} />
        <Stat label="Всего строк" value={report.totalRows} />
        <Stat label="Обработано строк" value={report.importedRows} />
        <Stat label="Ошибок" value={report.errorRows} />
        <Stat label="Новых адресов" value={report.newRows} />
        <Stat label="Обновлено адресов" value={report.updatedRows} />
        {report.mode === "sync" && <Stat label="Обнулено адресов" value={report.zeroedRows} />}
        <Stat label="Время" value={`${(report.durationMs / 1000).toFixed(1)} с`} />
      </div>

      {report.dryRun && <p className={modal.modalNote}>Это проверка — данные не записаны в базу.</p>}

      {report.warnings.map((warning) => (
        <p className={modal.modalNote} key={warning}>
          {warning}
        </p>
      ))}

      {report.preview.length > 0 && <PreviewTable rows={report.preview} />}

      {report.errors.length > 0 && (
        <div className={primitives.tableWrap}>
          <table className={primitives.table}>
            <thead>
              <tr>
                <th>Строка</th>
                <th>Причина</th>
              </tr>
            </thead>
            <tbody>
              {report.errors.map((e) => (
                <tr key={e.rowNumber}>
                  <td>{e.rowNumber}</td>
                  <td>{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className={modal.modalFoot}>
        <Button onClick={onBack}>{report.dryRun ? "Назад" : "Загрузить ещё файл"}</Button>
        {report.dryRun && report.errorRows === 0 && <Button variant="primary" onClick={onConfirm}>Подтвердить импорт</Button>}
        <Button variant="primary" onClick={onClose}>
          Готово
        </Button>
      </div>
    </>
  );
}

const ACTION_LABELS: Record<ImportPreviewAction, string> = {
  create: "Новый",
  update: "Обновление",
  zero: "Обнуление",
};

/** Что именно запишется в «Адреса» — не только счётчики, но и сами объекты: город/должность/адрес и «было → станет». ТЗ §5 требует такой предпросмотр, а не только итоги. */
function PreviewTable({ rows }: { rows: ImportPreviewRow[] }) {
  return (
    <div className={primitives.tableWrap}>
      <div className={primitives.tableScroll}>
        <table className={primitives.table}>
          <thead>
            <tr>
              <th>Действие</th>
              <th>Город</th>
              <th>Должность</th>
              <th>Адрес</th>
              <th>Было</th>
              <th>Станет</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={`${row.city}-${row.position}-${row.address}-${i}`}>
                <td>{ACTION_LABELS[row.action]}</td>
                <td>{row.city}</td>
                <td>{row.position}</td>
                <td>{row.address}</td>
                <td>{row.previousRequired ?? "—"}</td>
                <td>{row.required}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** ISO "2026-08-07" → "07.08.2026" — год важен здесь (в отличие от fmtDate из format.ts), импорты могут накопиться на дату из другого года. */
function formatDemandDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}.${month}.${year}`;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={primitives.field}>
      <label>{label}</label>
      <strong>{value}</strong>
    </div>
  );
}

/**
 * Supabase-js throws a plain `{message, code, details}` object, not an
 * `Error` instance — a bare `e instanceof Error` check silently swallowed
 * the real reason (missing table, RLS denial, etc.) behind a generic
 * fallback. This also covers the real `Error`s importDemand.ts throws
 * itself (unknown parser, no config for the project, wrong file format).
 */
function toErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e && typeof (e as { message: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return "Не удалось обработать файл";
}
