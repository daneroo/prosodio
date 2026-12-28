/** Server function for the lab's sample page. */
import { createServerFn } from "@tanstack/react-start";

import { drawsFolder } from "@prosodio/align/draw-files";

import { getConfig } from "#/lib/config";
import { readJudgedSample } from "#/lib/judged-sample";
import { getLibrary } from "#/lib/library";

/** `data` is the name of a draw; without one, the newest answers. */
export const fetchJudgedSample = createServerFn({ method: "GET" })
  .validator((name: string | undefined) => name)
  .handler(({ data: name }) => {
    const config = getConfig();
    const library = getLibrary(config);
    library.getIndex();
    return readJudgedSample(
      drawsFolder(config.repoRoot),
      config.activeRoot.name,
      name,
      (bookId) => library.getBook(bookId)?.metadata.durationSec,
    );
  });
