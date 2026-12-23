import { Link } from "react-router-dom";
import { ChevronRight, Download, Inbox } from "lucide-react";
import { formatDate, sizeText } from "../../lib/repoFormat";
import { routeFor } from "../../lib/repoTree";
import { EntryIcon, TypeLabel } from "./RepoBits";
import { subline } from "./RepoTable";

/** The same entries as RepoTable, as cards. */
export default function RepoGrid({
  items,
  selectedPath,
  onSelect,
  showLocation,
  emptyMessage,
}) {
  if (!items.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--repo-line)] px-6 py-16 text-center">
        <Inbox className="h-8 w-8 text-[var(--repo-faint)]" />
        <p className="text-[var(--repo-muted)]">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {items.map((item) => {
        const selected = item.path === selectedPath;
        const isDir = item.type === "dir";
        const sub = subline(item, showLocation);
        return (
          <li key={item.path}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => onSelect(item)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(item);
                }
              }}
              aria-pressed={selected}
              className={`flex h-full cursor-pointer flex-col gap-4 rounded-2xl border bg-[var(--repo-surface)] p-5 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/40 ${
                selected
                  ? "border-emerald-400/60 bg-emerald-400/[0.05] shadow-[0_0_0_1px_rgba(52,211,153,0.35)]"
                  : "border-[var(--repo-line)] hover:border-[var(--repo-line-strong)] hover:bg-[var(--repo-soft)]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <EntryIcon node={item} />
                {isDir ? (
                  <Link
                    to={routeFor(item.path)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`Open ${item.name}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--repo-line)] px-2.5 py-1.5 text-sm font-semibold text-[var(--repo-text-2)] transition hover:border-emerald-400/50 hover:text-[var(--repo-accent)]"
                  >
                    Open
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <a
                    href={item.url}
                    download
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`Download ${item.name}`}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition ${
                      selected
                        ? "bg-gradient-to-r from-emerald-400 to-teal-300 text-slate-950 shadow-lg shadow-emerald-500/20"
                        : "border border-[var(--repo-line)] text-[var(--repo-text-2)] hover:border-emerald-400/50 hover:text-[var(--repo-accent)]"
                    }`}
                  >
                    <Download className="h-4 w-4" />
                    Get
                  </a>
                )}
              </div>

              <div className="min-w-0 flex-1">
                {isDir ? (
                  <Link
                    to={routeFor(item.path)}
                    onClick={(event) => event.stopPropagation()}
                    className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-[var(--repo-text)] hover:text-[var(--repo-accent)]"
                    title={item.name}
                  >
                    {item.name}
                  </Link>
                ) : (
                  <p
                    className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-[var(--repo-text)]"
                    title={item.name}
                  >
                    {item.name}
                  </p>
                )}
                {sub ? (
                  <p className="mt-1 truncate text-[13px] text-[var(--repo-faint)]">
                    {sub}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[var(--repo-line)] pt-3 text-sm">
                <TypeLabel node={item} />
                <span className="truncate text-right text-[var(--repo-muted)]">
                  <span className="font-mono text-[var(--repo-text-2)]">
                    {sizeText(item)}
                  </span>
                  {item.modified ? ` · ${formatDate(item.modified)}` : ""}
                </span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
