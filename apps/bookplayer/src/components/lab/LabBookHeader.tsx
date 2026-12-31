/**
 * The line above a book's page in the lab: which book it is, and its other
 * pages. The tabs above it lead to the lists.
 */

import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { fetchBook } from "#/server/library";
import type { BookRow } from "#/server/library";

const PAGES = [
  { to: "/lab/alignment/$bookId", label: "Alignment" },
  { to: "/lab/epubtoc/$bookId", label: "EPUB TOC" },
  { to: "/lab/locate/$bookId", label: "Locate" },
] as const;

export function LabBookHeader({ bookId }: { bookId: string }) {
  const book = useBook(bookId);
  return (
    <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-2 text-xs text-quiet">
      <h1 className="min-w-0 text-sm font-medium text-content">
        {book?.title ?? bookId}
      </h1>
      {book?.author && <span>{book.author}</span>}
      <nav className="ml-auto flex gap-1">
        {PAGES.map(({ to, label }) => (
          <Link
            key={to}
            to={to}
            params={{ bookId }}
            className="rounded px-2 py-0.5"
            activeProps={{ className: "bg-raised text-primary" }}
            inactiveProps={{ className: "underline hover:text-content" }}
          >
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** null until it is known; the page works without. */
function useBook(bookId: string): BookRow | null {
  const [book, setBook] = useState<BookRow | null>(null);
  useEffect(() => {
    let cancelled = false;
    setBook(null);
    fetchBook({ data: bookId })
      .then((row) => {
        if (!cancelled) setBook(row);
      })
      .catch(() => {
        // The header names the book by its id.
      });
    return () => {
      cancelled = true;
    };
  }, [bookId]);
  return book;
}
