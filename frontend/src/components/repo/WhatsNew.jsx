import { Link } from "react-router-dom";
import { Download, Folder, RefreshCw } from "lucide-react";
import { formatBytes, formatDate, timeAgo } from "../../lib/repoFormat";
import { routeFor, segments } from "../../lib/repoTree";
import { RepoResources } from "./RepoDetail";
import { LayoutToggle, SectionLabel } from "./RepoBits";

// In the grid, each card lists this many files; the rest are a link.
const GRID_FILES = 3;

const WHATS_NEW_RANGES = [7, 30, 90];

const KINDS = {
  added: {
    label: "Added",
    dot: "bg-emerald-400",
    tone: "bg-emerald-400/15 text-emerald-700 dark:text-emerald-300",
  },
  updated: {
    label: "Updated",
    dot: "bg-sky-400",
    tone: "bg-sky-400/15 text-sky-700 dark:text-sky-300",
  },
  changed: {
    label: "Dated recently",
    dot: "bg-slate-400",
    tone: "bg-slate-400/15 text-[var(--repo-text-2)]",
  },
  removed: {
    label: "Removed",
    dot: "bg-rose-400",
    tone: "bg-rose-400/15 text-rose-700 dark:text-rose-300",
  },
};

const timeFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function formatTime(iso) {
  return iso ? timeFormat.format(new Date(iso)) : "—";
}

function KindChip({ kind, count }) {
  const { label, tone } = KINDS[kind];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${tone}`}
    >
      {count != null ? <span className="font-mono">{count}</span> : null}
      {count != null ? label.toLowerCase() : label}
    </span>
  );
}

function GroupCard({ group, now, compact }) {
  const crumbs = segments(group.path);
  const files = compact ? group.files.slice(0, GRID_FILES) : group.files;
  const more = group.fileCount - files.length;
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-surface)]">
      <div className="flex flex-wrap items-start gap-4 px-5 py-4 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-[var(--repo-accent)] ring-1 ring-[var(--repo-line)]">
          <Folder className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <Link
            to={routeFor(group.path)}
            className="block truncate text-lg font-semibold text-[var(--repo-text)] hover:text-[var(--repo-accent)]"
          >
            {crumbs.length ? crumbs.join(" / ") : "swrepo /"}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {Object.entries(group.counts)
              .filter(([, count]) => count > 0)
              .map(([kind, count]) => (
                <KindChip key={kind} kind={kind} count={count} />
              ))}
            {group.bytes ? (
              <span className="text-sm text-[var(--repo-muted)]">
                {formatBytes(group.bytes)}
              </span>
            ) : null}
          </div>
        </div>
        <span
          className="shrink-0 text-sm text-[var(--repo-muted)]"
          title={formatTime(group.latest)}
        >
          {timeAgo(group.latest, now)}
        </span>
      </div>
      <ul className="flex-1 border-t border-[var(--repo-line)]">
        {files.map((file) => (
          <li
            key={`${file.kind}:${file.path}`}
            className="flex items-center gap-3 border-t border-[var(--repo-line)] px-5 py-2.5 text-sm first:border-t-0 sm:px-6"
          >
            {compact ? (
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${KINDS[file.kind].dot}`}
                title={KINDS[file.kind].label}
              />
            ) : (
              <KindChip kind={file.kind} />
            )}
            <span
              className={`min-w-0 flex-1 truncate font-mono ${file.kind === "removed" ? "text-[var(--repo-faint)] line-through" : "text-[var(--repo-text-2)]"}`}
              title={file.path}
            >
              {file.path.slice(group.path.length)}
            </span>
            <span
              className={`hidden shrink-0 text-[var(--repo-muted)] ${compact ? "" : "sm:inline"}`}
            >
              {file.size != null ? formatBytes(file.size) : ""}
            </span>
            <span
              className={`hidden w-28 shrink-0 text-right text-[var(--repo-muted)] ${compact ? "" : "md:inline"}`}
              title={`Dated ${formatTime(file.modified)} on swrepo`}
            >
              {formatDate(file.at)}
            </span>
            {file.url ? (
              <a
                href={file.url}
                download
                className="shrink-0 rounded-lg p-1.5 text-[var(--repo-muted)] transition hover:bg-[var(--repo-soft-2)] hover:text-[var(--repo-accent)]"
                aria-label={`Download ${file.name}`}
                title="Download"
              >
                <Download className="h-4 w-4" />
              </a>
            ) : (
              <span className="w-7 shrink-0" />
            )}
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <Link
          to={routeFor(group.path)}
          className="block border-t border-[var(--repo-line)] px-5 py-2.5 text-sm text-[var(--repo-muted)] hover:text-[var(--repo-accent)] sm:px-6"
        >
          {more.toLocaleString("en-IN")} more {more === 1 ? "file" : "files"} ·
          open folder →
        </Link>
      ) : null}
    </li>
  );
}

export function WhatsNewList({
  data,
  status,
  days,
  onDays,
  onRetry,
  now,
  layout,
  onLayout,
}) {
  const grid = layout === "grid";
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-3">
        <div
          className="flex rounded-xl border border-[var(--repo-line)] p-1 text-sm"
          role="group"
          aria-label="Time range"
        >
          {WHATS_NEW_RANGES.map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => onDays(range)}
              aria-pressed={days === range}
              className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
                days === range
                  ? "bg-[var(--repo-soft-3)] text-[var(--repo-text)]"
                  : "text-[var(--repo-muted)] hover:text-[var(--repo-text-2)]"
              }`}
            >
              {range} days
            </button>
          ))}
        </div>
        {data?.totals ? (
          <p className="text-[15px] text-[var(--repo-muted)]">
            {Object.entries(data.totals)
              .filter(([, count]) => count > 0)
              .map(
                ([kind, count]) =>
                  `${count.toLocaleString("en-IN")} ${KINDS[kind].label.toLowerCase()}`,
              )
              .join(" · ") || "No changes"}
            {data.groupCount
              ? ` in ${data.groupCount} folder${data.groupCount === 1 ? "" : "s"}`
              : ""}
          </p>
        ) : null}
        <div className="ml-auto">
          <LayoutToggle layout={layout} onChange={onLayout} />
        </div>
      </div>

      <div className="mt-5">
        {status === "loading" ? (
          <p className="text-[var(--repo-muted)]">Loading…</p>
        ) : status === "error" ? (
          <p className="text-[var(--repo-muted)]">
            Could not load what’s new.{" "}
            <button
              type="button"
              onClick={onRetry}
              className="font-semibold text-[var(--repo-accent)] underline underline-offset-2"
            >
              Try again
            </button>
          </p>
        ) : !data?.sweptAt ? (
          <div className="rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-surface)] p-6">
            <p className="font-semibold text-[var(--repo-text)]">
              The first full read of swrepo is running
            </p>
            <p className="mt-1 text-[var(--repo-muted)]">
              It reads every folder once, which takes about two minutes.
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[var(--repo-line)] px-4 py-2 text-sm font-semibold text-[var(--repo-text-2)] hover:border-[var(--repo-line-strong)]"
            >
              <RefreshCw className="h-4 w-4" /> Check again
            </button>
          </div>
        ) : data.groups.length ? (
          <ul
            className={
              grid
                ? "grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3"
                : "space-y-4"
            }
          >
            {data.groups.map((group) => (
              <GroupCard
                key={group.path}
                group={group}
                now={now}
                compact={grid}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-surface)] p-6 text-[var(--repo-muted)]">
            Nothing was added, updated or removed on swrepo in the last {days}{" "}
            days.
          </p>
        )}
        {data?.groupCount > data?.groups?.length ? (
          <p className="mt-4 text-sm text-[var(--repo-muted)]">
            Showing the {data.groups.length} most recent of {data.groupCount}{" "}
            folders.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span className="text-[var(--repo-muted)]">{label}</span>
      <span className="text-right text-[var(--repo-text-2)]">{value}</span>
    </div>
  );
}

export function WhatsNewInfo({ data, ticketUrl, now }) {
  const stats = data?.stats;
  const firstRead =
    data?.baselineAt && data.baselineAt === data.sweptAt
      ? "This is the first full read, so nothing could be compared yet: until the next one, the list shows files whose own date on swrepo falls in the range."
      : null;
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-5 py-6 sm:px-7">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-[var(--repo-text)]">
          How this works
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--repo-muted)]">
          Every {data?.sweepMinutes ?? 60} minutes the CIC server reads every
          folder on swrepo and compares the files with the previous read.
        </p>
        <ul className="mt-3 space-y-2 text-[15px] leading-relaxed text-[var(--repo-muted)]">
          <li>
            <KindChip kind="added" /> a file that wasn’t there before.
          </li>
          <li>
            <KindChip kind="updated" /> same name, new size or date.
          </li>
          <li>
            <KindChip kind="removed" /> a file that is gone.
          </li>
          <li>
            <KindChip kind="changed" /> the file’s own date on swrepo is in the
            range.
          </li>
        </ul>
        <p className="mt-3 text-[13px] leading-relaxed text-[var(--repo-faint)]">
          Changes are grouped by the software folder they’re in, and dated by
          the read that found them. A change can take up to an hour to appear.
          {firstRead ? ` ${firstRead}` : ""}
        </p>
      </div>

      {data?.sweptAt ? (
        <div>
          <SectionLabel className="mb-2">Last full read</SectionLabel>
          <Fact
            label="Read"
            value={`${formatTime(data.sweptAt)} · ${timeAgo(data.sweptAt, now)}`}
          />
          {data.nextSweepAt ? (
            <Fact label="Next read" value={formatTime(data.nextSweepAt)} />
          ) : null}
          {stats ? (
            <>
              <Fact
                label="Files"
                value={stats.files?.toLocaleString("en-IN")}
              />
              <Fact
                label="Folders"
                value={stats.directories?.toLocaleString("en-IN")}
              />
              <Fact label="Total size" value={formatBytes(stats.totalBytes)} />
            </>
          ) : null}
          {data.durationMs != null ? (
            <Fact
              label="Took"
              value={`${Math.max(1, Math.round(data.durationMs / 1000))} s`}
            />
          ) : null}
          {data.errorCount ? (
            <Fact
              label="Folders not read"
              value={`${data.errorCount} (their files are kept as they were)`}
            />
          ) : null}
          {data.baselineAt ? (
            <Fact label="Tracking since" value={formatDate(data.baselineAt)} />
          ) : null}
        </div>
      ) : null}

      <RepoResources ticketUrl={ticketUrl} />
    </div>
  );
}
