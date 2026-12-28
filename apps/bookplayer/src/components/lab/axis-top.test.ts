import { expect, test } from "bun:test";

import { axisTop } from "./axis-top.ts";

test.each([
  [0, 2],
  [1, 2],
  [2, 2],
  [3, 4],
  [51, 60],
  [80, 80],
  [81, 100],
  [1_161_000, 1_200_000],
])("an axis for %d ends at %d", (max, top) => {
  expect(axisTop(max)).toBe(top);
});
