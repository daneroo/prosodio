import { describe, expect, test } from "bun:test";

import { sortRows } from "./sort-rows.ts";
import type { SortValue } from "./sort-rows.ts";

const sorted = (values: Array<SortValue>, descending: boolean) =>
  sortRows(values, (value) => value, descending);

describe("sortRows", () => {
  test("numbers go by size, both ways", () => {
    expect(sorted([10, 9, 0, -1], false)).toEqual([-1, 0, 9, 10]);
    expect(sorted([10, 9, 0, -1], true)).toEqual([10, 9, 0, -1]);
  });

  test("text goes by letter whatever its case, and by the numbers in it", () => {
    expect(sorted(["b 10", "B 9", "a"], false)).toEqual(["a", "B 9", "b 10"]);
  });

  test("rows without a value come last, both ways", () => {
    expect(sorted([null, 2, null, 0, 1], false)).toEqual([0, 1, 2, null, null]);
    expect(sorted([null, 2, null, 0, 1], true)).toEqual([2, 1, 0, null, null]);
  });

  test("equal rows keep their order, both ways, and the input is left alone", () => {
    const rows = [
      { id: "x", n: 1 },
      { id: "y", n: 1 },
      { id: "z", n: 0 },
    ];
    const ids = (descending: boolean) =>
      sortRows(rows, (row) => row.n, descending).map((row) => row.id);
    expect(ids(false)).toEqual(["z", "x", "y"]);
    expect(ids(true)).toEqual(["x", "y", "z"]);
    expect(rows.map((row) => row.id)).toEqual(["x", "y", "z"]);
  });
});
