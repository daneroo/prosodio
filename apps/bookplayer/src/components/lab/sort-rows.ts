/** Sorting for LabTable. */

/** What a column sorts by; null when the row has no value there. */
export type SortValue = string | number | null;

/** Rows without a value come last in both directions; equal rows keep the
 * order they came in. */
export function sortRows<T>(
  rows: ReadonlyArray<T>,
  valueOf: (row: T) => SortValue,
  descending: boolean,
): Array<T> {
  const direction = descending ? -1 : 1;
  return rows
    .map((row) => ({ row, value: valueOf(row) }))
    .sort(({ value: a }, { value: b }) => {
      if (a === null || b === null) {
        return Number(a === null) - Number(b === null);
      }
      return direction * compare(a, b);
    })
    .map(({ row }) => row);
}

function compare(a: string | number, b: string | number): number {
  return typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), "en", { numeric: true });
}
