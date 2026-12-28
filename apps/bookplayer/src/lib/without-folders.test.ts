import { expect, test } from "bun:test";

import { withoutFolders } from "./without-folders.ts";

test("an error for the page names the file, not its folder", () => {
  const error = "A: no such file, open '/vol/vtt/A.vtt'";
  expect(withoutFolders(error, ["/books", "/vol/vtt"])).toBe(
    "A: no such file, open 'A.vtt'",
  );
});
