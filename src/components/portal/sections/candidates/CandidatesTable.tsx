"use client";

import { memo } from "react";
import { Badge } from "@/components/portal/ui/Badge";
import { Button } from "@/components/portal/ui/Button";
import { useHorizontalScrollSync } from "@/components/portal/ui/useHorizontalScrollSync";
import { stageColor } from "@/lib/portal/candidateOptions";
import { avatarColor, fmtDateTime, initials } from "@/lib/portal/format";
import type { Candidate } from "@/lib/supabase/candidates.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import styles from "./CandidatesSection.module.css";

const CandidateRow = memo(function CandidateRow({ c, onRowClick }: {
  c: Candidate;
  onRowClick: (id: string) => void;
}) {
  return (
    <tr onClick={() => onRowClick(c.id)}>
      <td className={primitives.colSticky}>
        <div className={primitives.nameCell}>
          <div className={styles.avatarCell} style={{ background: avatarColor(c.full_name) }}>
            {initials(c.full_name)}
          </div>
          {c.full_name}
          {c.archived_at && <span className={styles.archivedNote}>(вышел)</span>}
        </div>
      </td>
      <td>{c.project}</td>
      <td>{c.city || "—"}</td>
      <td>{c.position || "—"}</td>
      <td>
        <Badge color={stageColor(c.stage)}>{c.stage ?? "Не начал"}</Badge>
      </td>
      <td className={primitives.muted}>{c.recruiter || "—"}</td>
      <td className={primitives.muted}>{c.manager || "—"}</td>
      <td className={primitives.muted}>{c.coordinator || "—"}</td>
      <td className={`${primitives.mono} ${primitives.muted}`}>{c.external_id || "—"}</td>
      <td className={primitives.mono}>{c.first_shift_at ? fmtDateTime(new Date(c.first_shift_at)) : "—"}</td>
    </tr>
  );
});

export const CandidatesTable = memo(function CandidatesTable({
  rows,
  total,
  onRowClick,
  onLoadMore,
}: {
  rows: Candidate[];
  total: number;
  onRowClick: (id: string) => void;
  onLoadMore: () => void;
}) {
  const { scrollRef, fakeRef, innerWidth } = useHorizontalScrollSync();

  return (
    <div className={primitives.tableWrap}>
      <div className={`${primitives.tableScroll} scroll-x`} ref={scrollRef}>
        <table className={`${primitives.table} ${primitives.tableClickable} ${styles.table}`}>
          <thead>
            <tr>
              <th className={primitives.colSticky} style={{ width: 220 }}>
                ФИО
              </th>
              <th>Проект</th>
              <th>Город</th>
              <th>Должность</th>
              <th>Стадия</th>
              <th>Рекрутер</th>
              <th>Менеджер</th>
              <th>Координатор</th>
              <th>External ID</th>
              <th>1-я смена</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <CandidateRow key={c.id} c={c} onRowClick={onRowClick} />
            ))}
          </tbody>
        </table>
      </div>
      <div className={`${primitives.hscrollFake} scroll-x`} ref={fakeRef}>
        <div className={primitives.hscrollFakeInner} style={{ width: `${innerWidth}px` }} />
      </div>
      <footer className={primitives.pager}>
        <span>
          Показано {rows.length} из {total}
        </span>
        {rows.length < total ? (
          <Button size="sm" onClick={onLoadMore}>
            Показать ещё
          </Button>
        ) : (
          <span>Прокрутите таблицу ползунком снизу →</span>
        )}
      </footer>
    </div>
  );
});
