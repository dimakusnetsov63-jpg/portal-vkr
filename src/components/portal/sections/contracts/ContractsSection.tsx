"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { PageHead } from "@/components/portal/ui/PageHead";
import { EmptyState, SkeletonRows } from "@/components/portal/ui/StateViews";
import primitives from "@/components/portal/ui/primitives.module.css";
import { visibleProjectOptions } from "@/lib/auth/projectAccess";
import type { ContractListRow } from "@/lib/contracts/database";
import { contractFields, contractTemplates, fieldRequired, fieldsFor, templateFitsProject } from "@/lib/contracts/model";
import styles from "./ContractsSection.module.css";

type ContractPage = { rows: ContractListRow[]; more: boolean };
const emptyPage: ContractPage = { rows: [], more: false };

export function ContractsSection() {
  const { currentUser, listOptions, listOptionsLoading, listOptionsError, canEdit, pushToast } = usePortal();
  const editable = canEdit("contracts");
  const projectOptions = visibleProjectOptions(
    currentUser.all_projects ? "head" : currentUser.role,
    currentUser.projects,
    listOptions.filter((option) => option.list_type === "project").map((option) => option.value),
  );
  const [project, setProject] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(emptyPage);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [newContract, setNewContract] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ project, page: String(page) });
        const response = await fetch(`/api/contracts?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        setResult(await response.json() as ContractPage);
      } catch {
        if (!controller.signal.aborted) setError("Не удалось загрузить договоры");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [project, page, refresh]);

  function onCreated(row: ContractListRow) {
    setNewContract(false);
    setProject(row.project);
    setPage(0);
    setRefresh((current) => current + 1);
    pushToast("Договор сохранён");
    const link = document.createElement("a");
    link.href = `/api/contracts?id=${row.id}`;
    link.download = "";
    link.click();
  }

  async function remove(row: ContractListRow) {
    if (deletingId || !window.confirm(`Удалить договор ${row.party_name} из проекта «${row.project}»?`)) return;
    setDeletingId(row.id);
    try {
      const response = await fetch(`/api/contracts?id=${encodeURIComponent(row.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Не удалось удалить договор");
      setResult((current) => ({ ...current, rows: current.rows.filter((item) => item.id !== row.id) }));
      pushToast("Договор удалён");
    } catch (reason) {
      pushToast(reason instanceof Error ? reason.message : "Не удалось удалить договор", "error");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={styles.section}>
      <div className={styles.toolbar}>
        <PageHead eyebrow="Документы по проектам">Договоры</PageHead>
        {editable && !newContract && (
          <Button variant="primary" data-guide="contracts-new" onClick={() => setNewContract(true)}>Создать договор</Button>
        )}
      </div>
      {newContract && editable && (
        <ContractForm
          initialProject={project}
          projects={projectOptions.filter((value) => listOptions.some((option) =>
            option.list_type === "project" && option.value === value && option.is_active,
          ))}
          projectsLoading={listOptionsLoading}
          projectsError={listOptionsError}
          onCancel={() => setNewContract(false)}
          onCreated={onCreated}
        />
      )}
      <section className={primitives.panel} aria-label="Реестр договоров">
        <div className={primitives.panelHead}>
          <h3>Реестр договоров</h3>
          <label className={styles.field}>
            Проект
            <select className={primitives.select} value={project} onChange={(event) => {
              setProject(event.target.value);
              setPage(0);
              setLoading(true);
            }}>
              <option value="">Все проекты</option>
              {projectOptions.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
        </div>
        {loading ? <SkeletonRows rows={4} /> : error ? (
          <div className={primitives.panelBody}>
            <p role="alert">{error}</p>
            <Button onClick={() => setRefresh((current) => current + 1)}>Повторить</Button>
          </div>
        ) : result.rows.length === 0 ? (
          <EmptyState title="Договоров пока нет" text="Здесь появятся сформированные договоры выбранных проектов." />
        ) : (
          <div className={primitives.tableScroll}>
            <table className={primitives.table}>
              <thead><tr><th>Проект</th><th>Исполнитель</th><th>Шаблон</th><th>Дата договора</th><th>Файл</th></tr></thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.project}</td><td>{row.party_name}</td><td>{row.template_label}</td>
                    <td>{row.signed_on.split("-").reverse().join(".")}</td>
                    <td className={styles.fileActions}>
                      <a href={`/api/contracts?id=${row.id}`} download aria-label={`Скачать договор: ${row.party_name}`}>Скачать Word</a>
                      {editable && <Button size="sm" danger disabled={deletingId === row.id} onClick={() => void remove(row)}>{deletingId === row.id ? "Удаление…" : "Удалить"}</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !error && (page > 0 || result.more) && (
          <div className={styles.pagination}>
            <Button size="sm" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Назад</Button>
            <span>Страница {page + 1}</span>
            <Button size="sm" disabled={!result.more} onClick={() => setPage((value) => value + 1)}>Далее</Button>
          </div>
        )}
      </section>
    </div>
  );
}

interface ContractFormProps {
  initialProject: string;
  projects: string[];
  projectsLoading: boolean;
  projectsError: string | null;
  onCancel: () => void;
  onCreated: (row: ContractListRow) => void;
}

function ContractForm({ initialProject, projects, projectsLoading, projectsError, onCancel, onCreated }: ContractFormProps) {
  const [selectedProject, setSelectedProject] = useState(initialProject);
  const [templateId, setTemplateId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<{ payload: string; id: string } | null>(null);
  const project = projects.includes(selectedProject) ? selectedProject : "";
  const templates = project ? contractTemplates.filter((item) => templateFitsProject(item, project)) : [];
  const template = templates.find((item) => item.id === templateId);
  const groups = [...new Set(templates.map((item) => item.group))];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!template || !project || busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const payload = JSON.stringify({ project, templateId, values });
    if (pending.current?.payload !== payload) pending.current = { payload, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pending.current.id, project, templateId, values }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Не удалось создать договор");
      onCreated(result as ContractListRow);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось создать договор");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={primitives.panel} onSubmit={submit}>
      <div className={primitives.panelHead}><h3>Новый договор</h3></div>
      <fieldset className={styles.form} disabled={busy}>
        <div className={styles.fields}>
          <label className={styles.field}>
            Проект
            <select required className={primitives.select} value={project} onChange={(event) => {
              setSelectedProject(event.target.value);
              setTemplateId("");
            }}>
              <option value="">{projectsLoading ? "Загрузка проектов…" : "Выбрать проект"}</option>
              {projects.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className={styles.field}>
            Шаблон договора
            <select required className={primitives.select} disabled={!project} value={templateId}
              onChange={(event) => setTemplateId(event.target.value)}>
              <option value="">Выбрать шаблон</option>
              {groups.map((group) => (
                <optgroup key={group} label={group}>
                  {templates.filter((item) => item.group === group).map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        {projectsError && <p role="alert">Не удалось загрузить проекты</p>}
        {!projectsLoading && !projectsError && !projects.length && <p>Нет доступных активных проектов.</p>}
        {template && (
          <div className={styles.fields} key={template.id}>
            {fieldsFor(template).map((key) => (
              <label className={styles.field} key={key}>
                {contractFields[key].label}
                <input className={styles.input} name={key} type={contractFields[key].type}
                  required={fieldRequired(key)} maxLength={500} autoComplete="off" />
              </label>
            ))}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className={styles.actions}>
          <Button onClick={onCancel}>Отмена</Button>
          <Button variant="primary" type="submit" disabled={!template}>
            {busy ? "Формируем договор…" : "Сохранить и скачать Word"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
