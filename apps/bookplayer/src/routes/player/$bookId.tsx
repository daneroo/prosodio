import { createFileRoute } from "@tanstack/react-router";

import { FollowPlayer } from "#/components/FollowPlayer";
import { LocalPlayer } from "#/components/LocalPlayer";
import { parseVisitTime, visitTimeWithin } from "#/lib/player-visit";
import { fetchFollowConfig } from "#/server/follow";
import { fetchBook } from "#/server/library";

interface PlayerSearch {
  /** Present: follow audiobookshelf's playback instead of playing audio. */
  follow?: "audiobookshelf";
  /** Local mode only. Present: a visit, opened at this many seconds. */
  at?: number;
}

export const Route = createFileRoute("/player/$bookId")({
  validateSearch: (search: Record<string, unknown>): PlayerSearch => {
    if (search.follow === "audiobookshelf") return { follow: "audiobookshelf" };
    const at = parseVisitTime(search.at);
    return at === undefined ? {} : { at };
  },
  loaderDeps: ({ search }) => ({ follow: search.follow }),
  loader: async ({ params, deps }) => ({
    book: await fetchBook({ data: params.bookId }),
    followConfig: deps.follow ? await fetchFollowConfig() : null,
  }),
  component: PlayerPage,
});

function PlayerPage() {
  const { book, followConfig } = Route.useLoaderData();
  const { at } = Route.useSearch();
  const visitTime = visitTimeWithin(at, book.durationSec);
  // Keyed by book: a follow-mode book switch stays on this route, and each
  // book starts with a fresh view. So does each visit, and the book after it:
  // none of a visit's state is left when the saved audio position is used.
  return followConfig ? (
    <FollowPlayer key={book.id} book={book} config={followConfig} />
  ) : (
    <LocalPlayer
      key={`${book.id}@${visitTime ?? ""}`}
      book={book}
      visitTime={visitTime}
    />
  );
}
