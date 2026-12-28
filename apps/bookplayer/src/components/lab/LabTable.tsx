/**
 * Shared table shell for `/lab` list surfaces (plan
 * thoughts/plans/lab-routes-refined.md, S1b; decisions D9/D10). Extracted
 * from the locate sweep page (lab.locate.index.tsx) so the upcoming Corpora,
 * Audiobooks, Epub, VTT, and Alignment surfaces (S2-S4) all render through
 * one component instead of five copies of the same `<table>`.
 *
 * Deliberately a plain semantic `<table>` — NO virtualization yet. Corpus
 * scale is ~1000 rows of simple cells, which renders acceptably as plain DOM;
 * this component is the single place virtualization (`@tanstack/react-virtual`,
 * already proven in Transcript.tsx) would be added later if a surface
 * outgrows it, so every list page gets that upgrade for free.
 *
 * Expand contract: when `renderDetail` is provided, every row gets a leading
 * chevron cell (ChevronRight collapsed, ChevronDown expanded). Clicking it
 * toggles a full-width detail `<tr><td colSpan=...>` immediately under that
 * row. Expansion state (a `Set` of row keys) lives inside this component —
 * callers never see it.
 *
 * Sorting is off unless a column has a `sortValue`: its header then sorts by
 * it, and clicking it again reverses. Rows otherwise stay in the caller's
 * order.
 */
import { Fragment, useState } from "react";
import type { ReactNode } from "react";

import { ChevronDown, ChevronRight } from "lucide-react";

import { sortRows } from "./sort-rows.ts";
import type { SortValue } from "./sort-rows.ts";

export interface LabColumn<T> {
  header: string;
  /** Makes the column sortable. */
  sortValue?: (row: T) => SortValue;
  /** For numbers: header and cells to the right. */
  alignRight?: boolean;
  /** Applied to body `<td>`s for this column only; headers keep the standard
   * header classes. */
  className?: string;
  cell: (row: T) => ReactNode;
}

/** For a column of plain numbers. */
export const numberColumn = {
  alignRight: true,
  className: "tabular-nums text-quiet",
};

export interface LabTableProps<T> {
  rows: Array<T>;
  /** Shown above the rows, wherever sorting puts those. */
  totalRow?: T;
  /** Header of the column the page opens sorted by, lowest first. */
  sortedBy?: string;
  rowKey: (row: T) => string;
  /** Key of the row the page is on, which is then marked. */
  currentKey?: string;
  columns: Array<LabColumn<T>>;
  /** Optional per-row detail content. Presence of this prop is what turns on
   * the chevron-expand column — see header comment. */
  renderDetail?: (row: T) => ReactNode;
  /** e.g. "min-w-[820px]" — table width floor before the wrapper scrolls. */
  minWidthClassName?: string;
}

export function LabTable<T>({
  rows,
  totalRow,
  sortedBy,
  rowKey,
  currentKey,
  columns,
  renderDetail,
  minWidthClassName,
}: LabTableProps<T>) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [sort, setSort] = useState({ header: sortedBy, descending: false });
  const sortValue = columns.find(
    (column) => column.header === sort.header,
  )?.sortValue;
  const sortedRows = sortValue
    ? sortRows(rows, sortValue, sort.descending)
    : rows;

  function sortBy(header: string) {
    setSort((prev) => ({
      header,
      descending: prev.header === header && !prev.descending,
    }));
  }

  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const columnCount = columns.length + (renderDetail ? 1 : 0);

  return (
    <div className="overflow-x-auto">
      <table
        className={`w-full ${minWidthClassName ?? ""} border-collapse text-left text-xs`}
      >
        <thead>
          <tr className="border-b border-border text-faint">
            {renderDetail && <th className="py-1 pr-3 font-medium"></th>}
            {columns.map((column) => (
              <HeaderCell
                key={column.header}
                column={column}
                sorted={
                  column.sortValue && column.header === sort.header
                    ? sort.descending
                      ? "descending"
                      : "ascending"
                    : undefined
                }
                onSort={() => sortBy(column.header)}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {totalRow !== undefined && (
            <tr className="border-b border-faint font-medium">
              {renderDetail && <td></td>}
              <Cells row={totalRow} columns={columns} />
            </tr>
          )}
          {sortedRows.map((row) => {
            const key = rowKey(row);
            const isExpanded = expanded.has(key);
            return (
              <Fragment key={key}>
                <tr
                  aria-current={key === currentKey || undefined}
                  className="border-b border-border aria-current:bg-raised"
                >
                  {renderDetail && (
                    <td className="py-1 pr-3">
                      <button
                        type="button"
                        onClick={() => toggle(key)}
                        aria-label={isExpanded ? "Collapse" : "Expand"}
                        className="text-faint hover:text-content"
                      >
                        {isExpanded ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                      </button>
                    </td>
                  )}
                  <Cells row={row} columns={columns} />
                </tr>
                {renderDetail && isExpanded && (
                  <tr className="border-b border-border">
                    <td colSpan={columnCount} className="p-3">
                      {renderDetail(row)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function HeaderCell<T>({
  column,
  sorted,
  onSort,
}: {
  column: LabColumn<T>;
  sorted: "ascending" | "descending" | undefined;
  onSort: () => void;
}) {
  const align = column.alignRight ? "text-right" : "";
  return (
    <th className={`py-1 pr-3 font-medium ${align}`} aria-sort={sorted}>
      {column.sortValue ? (
        <button
          type="button"
          onClick={onSort}
          className={`whitespace-nowrap transition-colors hover:text-content ${sorted ? "text-quiet" : ""}`}
        >
          {column.header}
          {sorted && (sorted === "ascending" ? " ▲" : " ▼")}
        </button>
      ) : (
        column.header
      )}
    </th>
  );
}

function Cells<T>({ row, columns }: { row: T; columns: Array<LabColumn<T>> }) {
  return columns.map((column) => (
    <td
      key={column.header}
      className={`py-1 pr-3 ${column.alignRight ? "text-right" : ""} ${column.className ?? ""}`}
    >
      {column.cell(row)}
    </td>
  ));
}
