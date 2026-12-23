import { Link } from "react-router-dom";
import { ChevronRight, Download, Inbox } from "lucide-react";
import { formatDate, sizeText } from "../../lib/repoFormat";
import { parentPath, routeFor } from "../../lib/repoTree";
import { EntryIcon, TypeLabel } from "./RepoBits";

/** Second line under a name: its location in search, else a folder's item count. */
export function subline(item, showLocation) {
  if (showLocation) {
    const parent = parentPath(item.path) ?? "/";
    return parent === "/" ? "swrepo /" : parent.replace(/\/$/, "");
  }
  if (item.type !== "dir") return null;
  if (item.childrenOmitted) return "Folder";
  const count = item.children?.length ?? 0;
  return count ? `${count} item${count === 1 ? "" : "s"}` : "Empty";
}

export default function RepoTable({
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
    <div className="overflow-hidden rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-surface)]">
      <table className="w-full table-fixed text-left">
        <thead>
          <tr className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--repo-faint)]">
            <th className="px-4 py-4 sm:px-6">Name</th>
            <th className="hidden w-[18%] px-3 py-4 md:table-cell">Modified</th>
            <th className="hidden w-[14%] px-3 py-4 sm:table-cell">Type</th>
            <th className="w-[84px] px-3 py-4 sm:w-[12%]">Size</th>
            <th className="w-[64px] px-3 py-4 sm:w-[136px] sm:px-6">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const selected = item.path === selectedPath;
            const isDir = item.type === "dir";
            const sub = subline(item, showLocation);
            return (
              <tr
                key={item.path}
                onClick={() => onSelect(item)}
                aria-selected={selected}
                className={`cursor-pointer border-t border-[var(--repo-line)] transition ${
                  selected
                    ? "bg-emerald-400/[0.05] shadow-[inset_3px_0_0_#34d399]"
                    : "hover:bg-[var(--repo-soft)]"
                }`}
              >
                <td className="px-4 py-3.5 sm:px-6">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <EntryIcon node={item} />
                    <div className="min-w-0">
                      {isDir ? (
                        <Link
                          to={routeFor(item.path)}
                          onClick={(event) => event.stopPropagation()}
                          className="block truncate text-[15px] font-semibold text-[var(--repo-text)] hover:text-[var(--repo-accent)]"
                          title={item.name}
                        >
                          {item.name}
                        </Link>
                      ) : (
                        <p
                          className="truncate text-[15px] font-semibold text-[var(--repo-text)]"
                          title={item.name}
                        >
                          {item.name}
                        </p>
                      )}
                      {sub ? (
                        <p className="truncate text-[13px] text-[var(--repo-faint)]">
                          {sub}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </td>
                <td className="hidden whitespace-nowrap px-3 text-sm text-[var(--repo-text-2)] md:table-cell">
                  {formatDate(item.modified)}
                </td>
                <td className="hidden px-3 sm:table-cell">
                  <TypeLabel node={item} />
                </td>
                <td className="whitespace-nowrap px-3 font-mono text-sm text-[var(--repo-text-2)]">
                  {sizeText(item)}
                </td>
                <td className="px-4 text-right sm:px-6">
                  {isDir ? (
                    <Link
                      to={routeFor(item.path)}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`Open ${item.name}`}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--repo-line)] px-3 py-2 text-sm font-semibold text-[var(--repo-text-2)] transition hover:border-emerald-400/50 hover:text-[var(--repo-accent)]"
                    >
                      <span className="hidden sm:inline">Open</span>
                      <ChevronRight className="h-4 w-4" />
                    </Link>
                  ) : (
                    <a
                      href={item.url}
                      download
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`Download ${item.name}`}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition ${
                        selected
                          ? "bg-gradient-to-r from-emerald-400 to-teal-300 text-slate-950 shadow-lg shadow-emerald-500/20"
                          : "border border-[var(--repo-line)] text-[var(--repo-text-2)] hover:border-emerald-400/50 hover:text-[var(--repo-accent)]"
                      }`}
                    >
                      <Download className="h-4 w-4" />
                      <span className="hidden sm:inline">Get</span>
                    </a>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
