import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  LifeBuoy,
  X,
} from "lucide-react";
import {
  downloadPlan,
  sizeText,
  formatBytes,
  formatDate,
} from "../../lib/repoFormat";
import { parentPath, routeFor } from "../../lib/repoTree";
import { EntryIcon, SectionLabel } from "./RepoBits";

export async function copyText(text) {
  // swrepo users are often on plain-http intranet pages, where navigator.clipboard is missing.
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  area.remove();
}

function CopyButton({ text, label = "Copy" }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await copyText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1.5 text-sm text-[var(--repo-muted)] transition hover:text-[var(--repo-text)]"
    >
      {copied ? (
        <Check className="h-4 w-4 text-[var(--repo-accent)]" />
      ) : (
        <Copy className="h-4 w-4" />
      )}
      {copied ? "Copied" : label}
    </button>
  );
}

function ResourceLink({ to, icon, external = false, children }) {
  const Icon = icon;
  const className =
    "group flex items-center gap-3 rounded-lg px-2 py-2 text-[15px] text-[var(--repo-text-2)] transition hover:bg-[var(--repo-soft-2)] hover:text-[var(--repo-text)]";
  const content = (
    <>
      <Icon className="h-[18px] w-[18px] shrink-0 text-[var(--repo-muted)] group-hover:text-[var(--repo-text-2)]" />
      <span className="flex-1">{children}</span>
      {external ? (
        <ExternalLink className="h-3.5 w-3.5 text-[var(--repo-faint)]" />
      ) : null}
    </>
  );
  return external ? (
    <a href={to} target="_blank" rel="noreferrer" className={className}>
      {content}
    </a>
  ) : (
    <Link to={to} className={className}>
      {content}
    </Link>
  );
}

export function RepoResources({ ticketUrl }) {
  return (
    <nav
      data-tour="resources"
      className="mt-auto border-t border-[var(--repo-line)] pt-5"
      aria-label="Resources"
    >
      <SectionLabel className="mb-2">Resources</SectionLabel>
      <ResourceLink to="/services/software-support" icon={BookOpen}>
        Install guides
      </ResourceLink>
      {ticketUrl ? (
        <ResourceLink to={ticketUrl} icon={LifeBuoy} external>
          Request software
        </ResourceLink>
      ) : null}
      <ResourceLink to="/" icon={ArrowLeft}>
        Back to CIC website
      </ResourceLink>
    </nav>
  );
}

function CodeLine({ line }) {
  const [command, ...rest] = line.split(" ");
  return (
    <>
      <span className="text-[var(--repo-accent)]">{command}</span>{" "}
      <span className="text-[var(--repo-text-2)]">{rest.join(" ")}</span>
    </>
  );
}

export default function RepoDetail({
  item,
  isCurrentFolder,
  siblings,
  ticketUrl,
  onSelect,
  onClose,
}) {
  const [shell, setShell] = useState(null);
  if (!item) return null;

  const isDir = item.type === "dir";
  const hasSubfolders =
    isDir &&
    (item.childrenOmitted ||
      (item.children ?? []).some((child) => child.type === "dir"));
  // Default to the visitor's own OS; the toggle switches.
  const activeShell =
    shell ?? (/windows/i.test(navigator.userAgent) ? "windows" : "unix");
  const plan = downloadPlan(item, activeShell);
  // The open folder lists what changed inside it; anything else, its neighbours.
  const nearby = isCurrentFolder ? (item.children ?? []) : siblings;
  const others = nearby
    .filter((sibling) => sibling.path !== item.path)
    .sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? ""))
    .slice(0, 6);
  const name = item.path === "/" ? "swrepo" : item.name;
  const location = parentPath(item.path);
  const subtitle =
    item.path === "/"
      ? "Campus software mirror"
      : `${isDir ? "Folder" : "File"} in ${location === "/" ? "swrepo /" : location.replace(/\/$/, "")}`;

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-5 py-6 sm:px-7">
      <div className="flex items-start gap-4">
        <EntryIcon node={item} size="lg" />
        <div className="min-w-0 flex-1 pt-1">
          <h2
            className="break-words text-2xl font-bold leading-tight tracking-tight text-[var(--repo-text)] sm:text-[28px]"
            title={item.name}
          >
            {name}
          </h2>
          <p className="mt-1 truncate text-[15px] text-[var(--repo-muted)]">
            {subtitle}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="rounded-xl border border-[var(--repo-line)] p-2.5 text-[var(--repo-text-2)] hover:text-[var(--repo-text)] xl:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>
      </div>

      {others.length ? (
        <div data-tour="recent">
          <SectionLabel className="mb-3">
            {isCurrentFolder
              ? "Recently changed here"
              : isDir
                ? "Also in this folder"
                : "Other files here"}
          </SectionLabel>
          <ul className="space-y-1">
            {others.map((sibling) => (
              <li key={sibling.path}>
                <button
                  type="button"
                  onClick={() => onSelect(sibling)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm transition hover:bg-[var(--repo-soft-2)]"
                >
                  <span className="truncate font-mono text-[var(--repo-text-2)]">
                    {sibling.name}
                  </span>
                  <span className="shrink-0 text-[var(--repo-muted)]">
                    {formatDate(sibling.modified)}
                    {sizeText(sibling) !== "—" ? ` · ${sizeText(sibling)}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {isDir ? (
        isCurrentFolder ? null : (
          <Link
            to={routeFor(item.path)}
            className="flex items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-300 px-5 py-4 text-lg font-bold text-slate-950 shadow-[0_10px_40px_-10px_rgba(45,212,191,0.6)] transition hover:brightness-105"
          >
            <FolderOpen className="h-5 w-5" />
            Open folder
            {item.children && !item.childrenOmitted
              ? ` · ${item.children.length} items`
              : ""}
          </Link>
        )
      ) : (
        <a
          href={item.url}
          download
          className="flex items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-300 px-5 py-4 text-lg font-bold text-slate-950 shadow-[0_10px_40px_-10px_rgba(45,212,191,0.6)] transition hover:brightness-105"
        >
          <Download className="h-5 w-5" />
          Download{item.size ? ` · ${formatBytes(item.size)}` : ""}
        </a>
      )}

      {item.url ? (
        <div data-tour="download">
          <div className="mb-3 flex items-center justify-between">
            <SectionLabel>
              {isDir ? "Download folder" : "Quick download"}
            </SectionLabel>
            <div className="flex rounded-lg border border-[var(--repo-line)] p-0.5 text-xs">
              {[
                ["unix", "Linux / macOS"],
                ["windows", "Windows"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setShell(key)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    activeShell === key
                      ? "bg-[var(--repo-soft-3)] text-[var(--repo-text)]"
                      : "text-[var(--repo-faint)] hover:text-[var(--repo-text-2)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-code)]">
            <div className="flex items-center justify-between border-b border-[var(--repo-line)] px-5 py-2.5">
              <span className="font-mono text-sm text-[var(--repo-faint)]">
                {activeShell === "windows" ? "PowerShell" : "Terminal"}
              </span>
              {plan.lines.length ? (
                <CopyButton text={plan.lines.join("\n")} />
              ) : null}
            </div>
            {plan.lines.length ? (
              <pre className="max-h-72 overflow-auto px-5 py-4 font-mono text-[13px] leading-7">
                {plan.lines.map((line, index) => (
                  <div key={index} className="whitespace-pre">
                    <CodeLine line={line} />
                  </div>
                ))}
              </pre>
            ) : null}
          </div>
          <p className="mt-2.5 text-[13px] leading-relaxed text-[var(--repo-faint)]">
            {plan.note ? `${plan.note} ` : ""}
            {isDir
              ? `Files are saved under the folder you run ${plan.lines.length > 1 ? "these" : "this"} in, with the same layout as on swrepo. `
              : ""}
            {hasSubfolders
              ? `${
                  activeShell === "windows"
                    ? "Each subfolder takes two lines: the first fetches its file list, the second downloads everything in it."
                    : "Each subfolder line downloads everything in it, however deep."
                } Large folders can take a minute to list before downloading starts. `
              : ""}
            Uses curl, built into Windows 10 and 11, macOS and most Linux
            systems. Run the same commands again to resume an interrupted
            download; finished files are skipped.
            {activeShell === "windows"
              ? " Command Prompt also works if you paste the lines in, but not from a saved .bat file."
              : ""}
          </p>
        </div>
      ) : null}

      <RepoResources ticketUrl={ticketUrl} />
    </div>
  );
}
