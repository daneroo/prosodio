/** The settings panel's groups in the player, the same from either bar: the
 *  Audio group is the player mode's own, last, so it is nearest the bottom
 *  bar. */
import type { ReactNode } from "react";

import { AppSettings } from "#/components/settings/AppSettings";
import { EbookSettings } from "#/components/settings/EbookSettings";
import type { BookRow } from "#/server/library";

export function PlayerSettings({
  book,
  audio,
}: {
  book: BookRow;
  audio?: ReactNode;
}) {
  return (
    <>
      <AppSettings />
      <EbookSettings
        inspectBookId={book.hasEpub && book.hasVtt ? book.id : undefined}
      />
      {audio}
    </>
  );
}
