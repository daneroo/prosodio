/**
 * /lab — layout route for the inspection pages: the top bar, with the lab's
 * tabs on its second line, and an Outlet. Each tab's pages (`lab.locate.*`, …)
 * nest under it by TanStack's file naming. Parsers is named but not built.
 *
 * Dev only: import.meta.env.DEV is checked before LabLayout mounts, so the
 * Outlet's children never fetch outside dev.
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
    <div className="flex h-dvh flex-col bg-page text-content">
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
      {/* The pages scroll in here, below the top bar, so that a table header can
          stick to the top without knowing how high the bar is. */}
      <main
        id="lab-scroller"
        data-scroll-restoration-id="lab"
        className="min-h-0 flex-1 overflow-auto"
      >
        <Outlet />
      </main>
    </div>
  );
}
