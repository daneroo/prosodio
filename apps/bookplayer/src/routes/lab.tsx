/**
 * /lab — layout route for the corpus inspection surfaces (plan
 * thoughts/plans/player-sync-core.md, S6/T1.2). Renders the top bar, with the
 * lab's tabs on its second line, and an Outlet; the live "Locate" tab and its
 * two pages (lab.locate.index.tsx, lab.locate.$bookId.tsx) nest under this
 * route via TanStack's path-based file naming (`lab.locate.*` -> children of
 * `lab`).
 * Align/Epub/Parsers are reserved placeholders — surfaces named in S6 but not
 * built yet.
 *
 * Dev-gated the same way as the two locate pages: import.meta.env.DEV is
 * checked before LabLayout mounts, so no hooks run and the Outlet's children
 * never get a chance to fetch outside dev.
 */
import { Link, Outlet, createFileRoute } from "@tanstack/react-router";

import { TopBar } from "#/components/TopBar";

export const Route = createFileRoute("/lab")({
  component: LabRoute,
});

function LabRoute() {
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-quiet">Lab is dev-only.</p>;
  }
  return <LabLayout />;
}

const TABS = [
  { to: "/lab/corpora", label: "Corpora" },
  { to: "/lab/audiobooks", label: "Audiobooks" },
  { to: "/lab/epub", label: "Epub" },
  { to: "/lab/epubtoc", label: "EPUB TOC" },
  { to: "/lab/vtt", label: "VTT" },
  { to: "/lab/alignment", label: "Alignment" },
  { to: "/lab/locate", label: "Locate" },
  { to: "/lab/logo", label: "Logo" },
] as const;

const RESERVED_TABS = ["Parsers"] as const;

function LabLayout() {
  return (
    <div className="min-h-screen bg-page text-content">
      <TopBar
        title={
          <Link to="/lab" className="hover:text-content">
            Lab
          </Link>
        }
        secondLine={
          <nav className="-mx-2 mt-1 flex flex-wrap gap-1 text-xs">
            {TABS.map((tab) => (
              <Link
                key={tab.to}
                to={tab.to}
                className="rounded px-2 py-1"
                activeProps={{ className: "bg-raised text-primary" }}
                inactiveProps={{ className: "text-quiet hover:text-content" }}
              >
                {tab.label}
              </Link>
            ))}
            {RESERVED_TABS.map((label) => (
              <span
                key={label}
                title="reserved"
                className="cursor-not-allowed rounded px-2 py-1 text-faint"
              >
                {label}
              </span>
            ))}
          </nav>
        }
      />
      <Outlet />
    </div>
  );
}
