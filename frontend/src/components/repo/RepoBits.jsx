import { File, Folder, LayoutGrid, List } from "lucide-react";
import { extensionOf } from "../../lib/repoFormat";

/** Folder or file icon: the only thing known for certain about an entry. */
export function EntryIcon({ node, size = "md" }) {
  const isDir = node?.type === "dir";
  const Icon = isDir ? Folder : File;
  const sizes = {
    md: ["h-10 w-10 rounded-xl", "h-5 w-5"],
    lg: ["h-16 w-16 rounded-2xl", "h-7 w-7"],
  };
  const [box, icon] = sizes[size];
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center ring-1 ring-[var(--repo-line)] ${box} ${
        isDir
          ? "bg-emerald-400/10 text-[var(--repo-accent)]"
          : "bg-[var(--repo-soft-2)] text-[var(--repo-muted)]"
      }`}
    >
      <Icon className={icon} />
    </span>
  );
}

/** "Folder", or the file's extension as written. */
export function TypeLabel({ node }) {
  const text =
    node.type === "dir" ? "Folder" : (extensionOf(node) ?? "No extension");
  return (
    <span className="inline-flex whitespace-nowrap rounded-md bg-slate-400/10 px-2 py-1 font-mono text-xs font-semibold text-[var(--repo-text-2)]">
      {text}
    </span>
  );
}

export function SectionLabel({ children, className = "" }) {
  return (
    <p
      className={`text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--repo-faint)] ${className}`}
    >
      {children}
    </p>
  );
}

/** List or grid: one choice shared by the folder view and What's new. */
export function LayoutToggle({ layout, onChange }) {
  return (
    <div
      className="flex rounded-xl border border-[var(--repo-line)] p-1"
      role="group"
      aria-label="Layout"
    >
      {[
        [
          "list",
          <List key="list" className="h-[18px] w-[18px]" />,
          "List view",
        ],
        [
          "grid",
          <LayoutGrid key="grid" className="h-[18px] w-[18px]" />,
          "Grid view",
        ],
      ].map(([key, icon, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={layout === key}
          aria-label={label}
          title={label}
          className={`rounded-lg p-1.5 transition ${
            layout === key
              ? "bg-[var(--repo-soft-3)] text-[var(--repo-text)]"
              : "text-[var(--repo-faint)] hover:text-[var(--repo-text-2)]"
          }`}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}
