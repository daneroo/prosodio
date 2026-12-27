/**
 * /lab/alignment — every book with both an EPUB and a transcript, each
 * linking to its alignment page. A plain list; nothing is computed here.
 */
import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { fetchLibrary } from "#/server/library";
import { LabTable } from "#/components/lab/LabTable";
import type { BookRow } from "#/server/library";
import type { LabColumn } from "#/components/lab/LabTable";

export const Route = createFileRoute("/lab/alignment/")({
  component: AlignmentRoute,
});

function AlignmentRoute() {
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-quiet">Alignment is dev-only.</p>;
  }
  return <AlignmentPage />;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; books: Array<BookRow> }
  | { status: "error"; message: string };

function AlignmentPage() {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetchLibrary()
      .then(({ books }) => {
        if (!cancelled)
          setState({ status: "ready", books: alignableBooks(books) });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="p-4">
      <h1 className="mb-3 text-sm font-medium text-quiet">
        Alignment — epub/vtt pairs
      </h1>
      {state.status === "loading" && (
        <p className="text-xs text-faint">Loading…</p>
      )}
      {state.status === "error" && (
        <p className="text-xs text-error">Load failed: {state.message}</p>
      )}
      {state.status === "ready" && <BookList books={state.books} />}
    </div>
  );
}

function alignableBooks(books: Array<BookRow>): Array<BookRow> {
  return books
    .filter((book) => book.hasEpub && book.hasVtt)
    .sort((a, b) => a.title.localeCompare(b.title));
}

function BookList({ books }: { books: Array<BookRow> }) {
  if (books.length === 0) {
    return (
      <p className="text-xs text-faint">
        No books with both an epub and a transcript.
      </p>
    );
  }
  return (
    <>
      <p className="mb-3 text-xs tabular-nums text-faint">
        {books.length} pairs
      </p>
      <LabTable rows={books} rowKey={(book) => book.id} columns={COLUMNS} />
    </>
  );
}

const COLUMNS: Array<LabColumn<BookRow>> = [
  {
    header: "title",
    className: "max-w-[300px] truncate",
    cell: (book) => (
      <Link
        to="/lab/alignment/$bookId"
        params={{ bookId: book.id }}
        className="truncate underline hover:text-content"
      >
        <span className="text-quiet">{book.title}</span>
      </Link>
    ),
  },
  {
    header: "author",
    className: "max-w-[200px] truncate text-faint",
    cell: (book) => book.author ?? "—",
  },
];
