import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  CircleHelp,
  Filter,
  Lock,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  TriangleAlert,
  X,
} from "lucide-react";
import RepoDetail from "../components/repo/RepoDetail";
import RepoGrid from "../components/repo/RepoGrid";
import RepoTable from "../components/repo/RepoTable";
import RepoTour, { tourTarget } from "../components/repo/RepoTour";
import { LayoutToggle } from "../components/repo/RepoBits";
import { WhatsNewInfo, WhatsNewList } from "../components/repo/WhatsNew";
import { useTheme } from "../context/ThemeContext";
import { useRepoBrowser } from "../hooks/useRepoBrowser";
import { apiRequest } from "../lib/api";
import { entrySize, formatDate, sizeText, timeAgo } from "../lib/repoFormat";
import {
  findNode,
  flatten,
  parentPath,
  routeFor,
  segments,
} from "../lib/repoTree";

// 24 fills whole rows of 2, 3 or 4 cards in the grid.
const PAGE_SIZE = 24;
const LAYOUT_KEY = "repo-layout";
// Bump the version when the tour gains steps, so everyone sees it once more.
const TOUR_KEY = "repo-tour-v1";

// In page order. Steps whose element isn't on screen (the right panel on a
// small screen, an empty "Recently changed here") are skipped.
const TOUR_STEPS = [
  {
    target: "entries",
    title: "Browse the software",
    text: "Everything on swrepo, folder by folder. Click a row to see its details and download commands; click Open to go inside.",
  },
  {
    target: "tabs",
    title: "Filter this folder",
    text: "Show only folders, only files, or what was updated in the last 90 days. The numbers count what is in this folder.",
  },
  {
    target: "search",
    title: "Search by name",
    text: "Finds files and folders anywhere on swrepo by name. Press Ctrl K (⌘K on a Mac) to jump here from anywhere on the page.",
  },
  {
    target: "view-options",
    title: "Sort and layout",
    text: "Sort by name, date or size, and switch between a list and a grid of cards.",
  },
  {
    target: "recent",
    title: "Recently changed here",
    text: "The newest items in the folder you are in, or next to the item you selected.",
  },
  {
    target: "download",
    title: "Download with one command",
    text: "Pick your system, copy the lines and paste them into a terminal. The whole folder downloads with the same layout as on swrepo; run them again to resume.",
  },
  {
    target: "resources",
    title: "Help",
    text: "Install guides, and a request form for software that isn’t here yet.",
  },
  {
    target: "whats-new",
    title: "What’s new",
    text: "Everything added, updated or removed anywhere on swrepo in the last 7, 30 or 90 days.",
  },
  {
    target: "status",
    title: "Always current",
    text: "Each folder you open is read from swrepo at that moment. This shows when the folder on screen was read.",
  },
  {
    target: "refresh",
    title: "Check again",
    text: "Reads the folder from swrepo once more, if you expect something new.",
  },
  {
    target: "theme",
    title: "Light or dark",
    text: "Switches the theme for the whole CIC website.",
  },
  {
    target: "tour-help",
    title: "That’s it",
    text: "You can replay this tour any time from this button.",
  },
];

function tourHidden() {
  try {
    return window.localStorage.getItem(TOUR_KEY) === "hidden";
  } catch {
    return false;
  }
}
const RECENT_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const SORTS = {
  name: "Name",
  modified: "Recently updated",
  size: "Largest first",
};

function isRecent(node, now) {
  return (
    Boolean(node.modified) &&
    now - new Date(node.modified).getTime() <= RECENT_DAYS * DAY_MS
  );
}

function compareBy(sort) {
  return (a, b) => {
    if (sort === "modified")
      return (b.modified ?? "").localeCompare(a.modified ?? "");
    if (sort === "size")
      return (entrySize(b).bytes ?? -1) - (entrySize(a).bytes ?? -1);
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  };
}

function Tabs({ tabs, active, onChange }) {
  return (
    <div
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--repo-line)]"
      role="tablist"
    >
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.key)}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-[15px] transition sm:px-5 ${
              selected
                ? "border-emerald-400 font-medium text-[var(--repo-text)]"
                : "border-transparent text-[var(--repo-muted)] hover:text-[var(--repo-text-2)]"
            }`}
          >
            {tab.label}
            <span className="rounded-md bg-[var(--repo-soft-2)] px-1.5 py-0.5 font-mono text-xs text-[var(--repo-muted)]">
              {tab.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function readLayout() {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

function Pagination({ page, pages, onChange }) {
  if (pages <= 1) return null;
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const numbers = Array.from(
    { length: Math.min(5, pages) },
    (_, index) => start + index,
  );
  const button =
    "min-w-11 rounded-xl border px-3.5 py-2.5 text-[15px] transition disabled:opacity-40";
  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label="Pages">
      <button
        type="button"
        disabled={page === 1}
        onClick={() => onChange(page - 1)}
        className={`${button} border-[var(--repo-line)] text-[var(--repo-text-2)] hover:border-[var(--repo-line-strong)]`}
      >
        ← Prev
      </button>
      {numbers.map((number) => (
        <button
          key={number}
          type="button"
          onClick={() => onChange(number)}
          aria-current={number === page ? "page" : undefined}
          className={`${button} ${number === page ? "border-emerald-400/70 bg-emerald-400/10 text-[var(--repo-accent)]" : "border-[var(--repo-line)] text-[var(--repo-text-2)] hover:border-[var(--repo-line-strong)]"}`}
        >
          {number}
        </button>
      ))}
      <button
        type="button"
        disabled={page === pages}
        onClick={() => onChange(page + 1)}
        className={`${button} border-[var(--repo-line)] text-[var(--repo-text-2)] hover:border-[var(--repo-line-strong)]`}
      >
        Next →
      </button>
    </nav>
  );
}

function SkeletonRows() {
  return (
    <div
      className="overflow-hidden rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-surface)]"
      aria-busy="true"
      aria-label="Loading"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-4 border-t border-[var(--repo-line)] px-6 py-4 first:border-t-0"
        >
          <div className="h-10 w-10 animate-pulse rounded-xl bg-[var(--repo-soft-2)]" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 animate-pulse rounded bg-[var(--repo-soft-2)]" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-[var(--repo-soft-2)]" />
          </div>
          <div className="hidden h-3.5 w-16 animate-pulse rounded bg-[var(--repo-soft-2)] sm:block" />
        </div>
      ))}
    </div>
  );
}

function Banner({ tone, children }) {
  const tones = {
    amber:
      "border-amber-400/20 bg-amber-400/[0.06] text-amber-900 dark:text-amber-100",
    rose: "border-rose-400/20 bg-rose-400/[0.06] text-rose-900 dark:text-rose-100",
  };
  return (
    <div
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${tones[tone]}`}
      role="status"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

function DeniedScreen() {
  return (
    <main className="repo-theme flex min-h-screen items-center justify-center bg-[var(--repo-bg)] px-6 text-[var(--repo-text-2)]">
      <div className="max-w-md text-center">
        <span className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--repo-soft-2)] text-[var(--repo-accent)] ring-1 ring-[var(--repo-line)]">
          <Lock className="h-6 w-6" />
        </span>
        <h1 className="text-2xl font-bold text-[var(--repo-text)]">
          swrepo is on the campus network
        </h1>
        <p className="mt-3 text-[var(--repo-muted)]">
          The software repository opens from the IIT Kharagpur network. Off
          campus, connect to the CIC VPN first, then reload this page.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            to="/services/vpn"
            className="rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 px-5 py-3 font-semibold text-slate-950"
          >
            Set up VPN
          </Link>
          <Link
            to="/"
            className="rounded-xl border border-[var(--repo-line)] px-5 py-3 font-semibold text-[var(--repo-text-2)] hover:border-[var(--repo-line-strong)]"
          >
            Back to CIC website
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function Repo() {
  const params = useParams();
  const path = useMemo(
    () =>
      `/${segments(params["*"] ?? "")
        .map((part) => `${part}/`)
        .join("")}`,
    [params],
  );

  const [searchParams] = useSearchParams();
  const showNew = searchParams.get("view") === "new";
  const { root, indexInfo, access, folder, checking, refresh, inspect } =
    useRepoBrowser(path);
  const [newDays, setNewDays] = useState(30);
  const [whatsNew, setWhatsNew] = useState({ status: "idle", data: null });
  const [newReload, setNewReload] = useState(0);
  const { isDark, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("all");
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(1);
  const [selectedPath, setSelectedPath] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [ticketUrl, setTicketUrl] = useState(null);
  const [layout, setLayoutState] = useState(readLayout);
  const [tourSteps, setTourSteps] = useState(null);
  const tourShown = useRef(false);
  const setLayout = useCallback((next) => {
    setLayoutState(next);
    try {
      window.localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      // Private browsing: the choice just lasts for this visit.
    }
  }, []);
  const [now, setNow] = useState(() => Date.now());
  const searchRef = useRef(null);

  useEffect(() => {
    document.title = "Repo · swrepo IIT Kharagpur";
    apiRequest("/helpdesk-access")
      .then((response) =>
        setTicketUrl(response?.allowed ? response.ticketUrl : null),
      )
      .catch(() => setTicketUrl(null));
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  // A new folder starts from a clean slate.
  useEffect(() => {
    setSelectedPath(null);
    setPage(1);
    setTab("all");
    setQuery("");
    setDetailOpen(false);
  }, [path]);

  useEffect(() => {
    setPage(1);
  }, [query, tab, sort]);

  // Read only when the view is opened, its range changes or refresh is pressed.
  useEffect(() => {
    if (!showNew) return undefined;
    const controller = new AbortController();
    setWhatsNew((current) => ({ ...current, status: "loading" }));
    fetch(`/api/repo/whats-new?days=${newDays}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then((data) => setWhatsNew({ status: "ok", data }))
      .catch((error) => {
        if (error.name !== "AbortError")
          setWhatsNew((current) => ({ ...current, status: "error" }));
      });
    return () => controller.abort();
  }, [showNew, newDays, newReload]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "Escape") {
        setDetailOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const everything = useMemo(() => flatten(root), [root]);
  const byPath = useMemo(
    () => new Map(everything.map((node) => [node.path, node])),
    [everything],
  );
  const currentNode = path === "/" ? root : findNode(root, path);
  const trimmedQuery = query.trim().toLowerCase();
  const mode = trimmedQuery ? "search" : "folder";

  const sourceItems = useMemo(() => {
    if (mode === "search") {
      const words = trimmedQuery.split(/\s+/);
      return everything
        .filter((node) => {
          const haystack = node.name.toLowerCase();
          return words.every((word) => haystack.includes(word));
        })
        .slice(0, 1000);
    }
    return currentNode?.children ?? [];
  }, [mode, trimmedQuery, everything, currentNode]);

  const effectiveSort = sort ?? "name";
  const tabs = useMemo(() => {
    const counts = { all: sourceItems.length, dir: 0, file: 0, updated: 0 };
    for (const item of sourceItems) {
      counts[item.type] += 1;
      if (isRecent(item, now)) counts.updated += 1;
    }
    return [
      { key: "all", label: "All", count: counts.all },
      { key: "dir", label: "Folders", count: counts.dir },
      { key: "file", label: "Files", count: counts.file },
      { key: "updated", label: "Updated", count: counts.updated },
    ];
  }, [sourceItems, now]);

  const visibleItems = useMemo(() => {
    const filtered = sourceItems.filter((item) => {
      if (tab === "dir" || tab === "file") return item.type === tab;
      if (tab === "updated") return isRecent(item, now);
      return true;
    });
    return [...filtered].sort(compareBy(effectiveSort));
  }, [sourceItems, tab, now, effectiveSort]);

  const pages = Math.max(1, Math.ceil(visibleItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const pageItems = visibleItems.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const selected = selectedPath
    ? (byPath.get(selectedPath) ??
      sourceItems.find((item) => item.path === selectedPath))
    : null;
  const detailItem =
    selected ?? (mode === "folder" ? currentNode : pageItems[0]) ?? null;
  const detailParent = detailItem ? parentPath(detailItem.path) : null;
  const detailSiblings =
    (detailParent ? findNode(root, detailParent)?.children : null) ?? [];

  const selectItem = useCallback(
    (item) => {
      setSelectedPath(item.path);
      // A click on a folder reads it (and one level below) from swrepo now.
      if (item.type === "dir") inspect(item.path);
      if (!window.matchMedia("(min-width: 1280px)").matches)
        setDetailOpen(true);
    },
    [inspect],
  );

  const startTour = useCallback(() => {
    const steps = TOUR_STEPS.filter((step) => tourTarget(step.target));
    if (!steps.length) return;
    setDetailOpen(false);
    setTourSteps(steps);
  }, []);

  const finishTour = useCallback((choice) => {
    setTourSteps(null);
    if (choice !== "never") return;
    try {
      window.localStorage.setItem(TOUR_KEY, "hidden");
    } catch {
      // Private browsing: it will just show again next time.
    }
  }, []);

  // First visit: once the folder has drawn, start the tour unless declined.
  const tourReady = access === "ok" && Boolean(currentNode) && !showNew;
  useEffect(() => {
    if (!tourReady || tourShown.current || tourHidden()) return undefined;
    const timer = window.setTimeout(() => {
      tourShown.current = true;
      startTour();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [tourReady, startTour]);

  if (access === "denied") return <DeniedScreen />;

  const crumbs = segments(path);
  let title = path === "/" ? "All software" : crumbs[crumbs.length - 1];
  let subtitle;
  if (showNew) {
    title = "What’s new on swrepo";
    subtitle =
      "Files added, updated or removed anywhere on swrepo, however deep, newest first.";
  } else if (mode === "search") {
    title = `Results for “${query.trim()}”`;
    subtitle = `${sourceItems.length.toLocaleString("en-IN")} matches among folders read so far. Open a folder to search deeper inside it.`;
  } else if (path === "/") {
    subtitle =
      "Software, operating systems and tools mirrored by CIC for IIT Kharagpur. Downloads come straight from the campus mirror.";
  } else if (currentNode) {
    const children = currentNode.children ?? [];
    const folders = children.filter((child) => child.type === "dir").length;
    subtitle = [
      folders ? `${folders} folder${folders === 1 ? "" : "s"}` : null,
      children.length - folders
        ? `${children.length - folders} file${children.length - folders === 1 ? "" : "s"}`
        : null,
      entrySize(currentNode).bytes ? sizeText(currentNode) : null,
      currentNode.modified
        ? `updated ${formatDate(currentNode.modified)}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  const loading =
    !currentNode &&
    mode === "folder" &&
    (access === "loading" || folder.status === "loading");
  const statusPill =
    folder.status === "live"
      ? ["bg-emerald-400", `Read from swrepo ${timeAgo(folder.checkedAt, now)}`]
      : folder.status === "stale"
        ? ["bg-amber-400", "Saved copy"]
        : folder.status === "error"
          ? ["bg-rose-500", "Offline"]
          : ["bg-slate-500", "Checking…"];
  const shortcut =
    typeof navigator !== "undefined" && /mac/i.test(navigator.platform)
      ? "⌘K"
      : "Ctrl K";

  const EntryView = layout === "grid" ? RepoGrid : RepoTable;
  const detail = showNew ? (
    <WhatsNewInfo data={whatsNew.data} ticketUrl={ticketUrl} now={now} />
  ) : detailItem ? (
    <RepoDetail
      key={detailItem.path}
      item={detailItem}
      isCurrentFolder={mode === "folder" && detailItem.path === path}
      siblings={detailSiblings}
      ticketUrl={ticketUrl}
      onSelect={selectItem}
      onClose={() => setDetailOpen(false)}
    />
  ) : (
    <div className="flex h-full items-center justify-center p-8 text-center text-[var(--repo-faint)]">
      Select an item to see its details.
    </div>
  );

  return (
    <div className="repo-theme min-h-screen bg-[var(--repo-bg)] text-[var(--repo-text-2)] antialiased">
      <div className="mx-auto flex min-h-screen max-w-[2000px]">
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:px-12 lg:py-8">
          <header className="flex items-center gap-3">
            <nav
              className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap text-[15px]"
              aria-label="Breadcrumb"
            >
              <Link
                to="/repo"
                className="text-[var(--repo-muted)] hover:text-[var(--repo-text-2)]"
              >
                Software
              </Link>
              {showNew ? (
                <span className="flex items-center gap-2">
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--repo-faint)]" />
                  <span className="text-[var(--repo-text)]">What’s new</span>
                </span>
              ) : null}
              {(showNew ? [] : crumbs).map((crumb, index) => {
                const crumbPath = `/${crumbs
                  .slice(0, index + 1)
                  .map((part) => `${part}/`)
                  .join("")}`;
                const last = index === crumbs.length - 1;
                return (
                  <span key={crumbPath} className="flex items-center gap-2">
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--repo-faint)]" />
                    {last ? (
                      <span className="text-[var(--repo-text)]">{crumb}</span>
                    ) : (
                      <Link
                        to={routeFor(crumbPath)}
                        className="text-[var(--repo-muted)] hover:text-[var(--repo-text-2)]"
                      >
                        {crumb}
                      </Link>
                    )}
                  </span>
                );
              })}
            </nav>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                data-tour="whats-new"
                to={showNew ? routeFor(path) : "/repo?view=new"}
                aria-pressed={showNew}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                  showNew
                    ? "border-emerald-400/60 bg-emerald-400/10 text-[var(--repo-accent)]"
                    : "border-[var(--repo-line)] text-[var(--repo-text-2)] hover:border-[var(--repo-line-strong)] hover:text-[var(--repo-text)]"
                }`}
              >
                <Sparkles className="h-[18px] w-[18px]" />
                <span className="hidden sm:inline">What’s new</span>
              </Link>
              <span
                data-tour="status"
                className={`hidden items-center gap-2 rounded-full border border-[var(--repo-line)] px-3 py-1.5 text-xs text-[var(--repo-text-2)] ${showNew ? "" : "sm:flex"}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusPill[0]}`} />
                {statusPill[1]}
              </span>
              <button
                type="button"
                data-tour="theme"
                onClick={toggleTheme}
                aria-label={`Switch to ${isDark ? "light" : "dark"} theme`}
                title={`Switch to ${isDark ? "light" : "dark"} theme`}
                className="rounded-xl border border-[var(--repo-line)] p-2.5 text-[var(--repo-text-2)] transition hover:border-[var(--repo-line-strong)] hover:text-[var(--repo-text)]"
              >
                {isDark ? (
                  <Sun className="h-5 w-5" />
                ) : (
                  <Moon className="h-5 w-5" />
                )}
              </button>
              <button
                type="button"
                onClick={
                  showNew ? () => setNewReload((count) => count + 1) : refresh
                }
                className="rounded-xl border border-[var(--repo-line)] p-2.5 text-[var(--repo-text-2)] transition hover:border-[var(--repo-line-strong)] hover:text-[var(--repo-text)]"
                aria-label="Check swrepo now"
                data-tour="refresh"
                title="Check swrepo now"
              >
                <RefreshCw
                  className={`h-5 w-5 ${(showNew ? whatsNew.status === "loading" : checking) ? "animate-spin" : ""}`}
                />
              </button>
              <button
                type="button"
                data-tour="tour-help"
                onClick={startTour}
                className="rounded-xl border border-[var(--repo-line)] p-2.5 text-[var(--repo-text-2)] transition hover:border-[var(--repo-line-strong)] hover:text-[var(--repo-text)]"
                aria-label="Take the tour of this page"
                title="Take the tour"
              >
                <CircleHelp className="h-5 w-5" />
              </button>
            </div>
          </header>

          <div className="mt-8 sm:mt-10">
            <h1 className="break-words text-3xl font-bold tracking-tight text-[var(--repo-text)] sm:text-[44px] sm:leading-[1.1]">
              {title}
            </h1>
            {subtitle ? (
              <p className="mt-3 max-w-3xl text-base text-[var(--repo-muted)] sm:text-lg">
                {subtitle}
              </p>
            ) : null}
          </div>

          {showNew ? (
            <WhatsNewList
              layout={layout}
              onLayout={setLayout}
              data={whatsNew.data}
              status={whatsNew.status}
              days={newDays}
              onDays={setNewDays}
              onRetry={() => setNewReload((count) => count + 1)}
              now={now}
            />
          ) : (
            <>
              <div className="mt-6 space-y-3">
                {mode === "folder" && folder.status === "stale" ? (
                  <Banner tone="amber">
                    swrepo didn’t answer, so this is the copy saved
                    {indexInfo?.updatedAt || indexInfo?.generatedAt
                      ? ` ${timeAgo(indexInfo.updatedAt ?? indexInfo.generatedAt, now)}`
                      : " earlier"}
                    . It updates by itself once swrepo is back.
                  </Banner>
                ) : null}
                {mode === "folder" && folder.status === "missing" ? (
                  <Banner tone="rose">
                    This folder no longer exists on swrepo.{" "}
                    <Link
                      to={routeFor(parentPath(path) ?? "/")}
                      className="font-semibold underline underline-offset-2"
                    >
                      Go up a level
                    </Link>
                  </Banner>
                ) : null}
                {mode === "folder" && folder.status === "error" ? (
                  <Banner tone="rose">{folder.error}</Banner>
                ) : null}
              </div>

              <div className="mt-6" data-tour="tabs">
                <Tabs tabs={tabs} active={tab} onChange={setTab} />
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <label
                  data-tour="search"
                  className="flex min-w-[16rem] flex-1 items-center gap-3 rounded-xl border border-[var(--repo-line)] bg-[var(--repo-surface)] px-4 py-2.5 focus-within:border-emerald-400/50 focus-within:ring-2 focus-within:ring-emerald-400/10"
                >
                  <Search className="h-[18px] w-[18px] shrink-0 text-[var(--repo-faint)]" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search swrepo by name"
                    className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--repo-text)] placeholder:text-[var(--repo-faint)] focus:outline-none"
                    aria-label="Search the repository"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        searchRef.current?.focus();
                      }}
                      className="rounded-md p-1 text-[var(--repo-faint)] hover:text-[var(--repo-text)]"
                      aria-label="Clear search"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <kbd className="hidden rounded-md border border-[var(--repo-line)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--repo-muted)] sm:inline">
                      {shortcut}
                    </kbd>
                  )}
                </label>
                <div
                  data-tour="view-options"
                  className="flex items-center gap-3"
                >
                  <label className="flex items-center gap-2 rounded-xl border border-[var(--repo-line)] px-4 py-2.5 text-[15px] text-[var(--repo-text-2)]">
                    <Filter className="h-4 w-4 text-[var(--repo-muted)]" />
                    <span className="sr-only">Sort by</span>
                    <select
                      value={effectiveSort}
                      onChange={(event) => setSort(event.target.value)}
                      className="cursor-pointer bg-transparent focus:outline-none [&>option]:bg-[var(--repo-panel)]"
                    >
                      {Object.entries(SORTS).map(([key, label]) => (
                        <option key={key} value={key}>
                          Sort: {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <LayoutToggle layout={layout} onChange={setLayout} />
                </div>
              </div>

              <div className="mt-4" data-tour="entries">
                {loading ? (
                  <SkeletonRows />
                ) : (
                  <EntryView
                    items={pageItems}
                    selectedPath={detailItem?.path}
                    onSelect={selectItem}
                    showLocation={mode === "search"}
                    emptyMessage={
                      sourceItems.length
                        ? "Nothing matches these filters."
                        : mode === "search"
                          ? "No matches. Open a folder to search deeper inside it."
                          : "This folder is empty."
                    }
                  />
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 pb-6">
                <p className="text-[15px] text-[var(--repo-muted)]">
                  Showing{" "}
                  <span className="font-semibold text-[var(--repo-text-2)]">
                    {pageItems.length}
                  </span>{" "}
                  of {visibleItems.length.toLocaleString("en-IN")}{" "}
                  {visibleItems.length === 1 ? "entry" : "entries"}
                </p>
                <Pagination
                  page={currentPage}
                  pages={pages}
                  onChange={setPage}
                />
              </div>

              {mode === "folder" && path !== "/" ? (
                <Link
                  to={routeFor(parentPath(path) ?? "/")}
                  className="inline-flex items-center gap-2 text-sm text-[var(--repo-muted)] hover:text-[var(--repo-text-2)]"
                >
                  <ArrowLeft className="h-4 w-4" /> Up one level
                </Link>
              ) : null}
            </>
          )}
        </main>

        <aside className="sticky top-0 hidden h-screen w-[440px] shrink-0 border-l border-[var(--repo-line)] bg-[var(--repo-panel)] xl:block">
          {detail}
        </aside>

        {detailOpen && detailItem && !showNew ? (
          <div className="fixed inset-0 z-40 xl:hidden">
            <button
              type="button"
              className="absolute inset-0 bg-black/60"
              aria-label="Close details"
              onClick={() => setDetailOpen(false)}
            />
            <aside className="absolute inset-y-0 right-0 w-full max-w-[440px] border-l border-[var(--repo-line)] bg-[var(--repo-panel)] shadow-2xl">
              {detail}
            </aside>
          </div>
        ) : null}
      </div>
      {tourSteps ? <RepoTour steps={tourSteps} onFinish={finishTour} /> : null}
    </div>
  );
}
