// Formatting and download commands for swrepo entries. Nothing here is
// inferred from names: swrepo has no naming convention to rely on.

import { isFullyListed } from "./repoTree";

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

export function formatBytes(bytes) {
  if (bytes == null || Number.isNaN(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")} ${UNITS[unit]}`;
}

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function formatDate(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : dateFormat.format(date);
}

export function timeAgo(value, now = Date.now()) {
  if (!value) return "—";
  const then = typeof value === "number" ? value : new Date(value).getTime();
  if (Number.isNaN(then)) return "—";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/**
 * A file's extension exactly as written (".iso", ".tar.gz"), or null.
 * Shown as-is: nothing is inferred from it.
 */
/**
 * An entry's size in bytes, and whether it is exact.
 *
 * Apache gives no folder sizes. A folder listed all the way down is summed
 * live; otherwise the total from the server's last full read of swrepo
 * (totalSize, at most an hour old) is used. Only if neither is available is
 * the sum of what has been listed shown, as a lower bound.
 */
export function entrySize(node) {
  if (!node) return { bytes: null, exact: false };
  if (node.type !== "dir") return { bytes: node.size ?? null, exact: true };
  const listed = node.size ?? 0;
  if (isFullyListed(node)) return { bytes: listed, exact: true };
  if (node.totalSize != null && node.totalSize >= listed)
    return { bytes: node.totalSize, exact: true };
  return { bytes: listed || null, exact: false };
}

/** "2.1 GB", or "≥ 2.1 GB" when only part of a folder has been read. */
export function sizeText(node) {
  const { bytes, exact } = entrySize(node);
  if (bytes == null) return "—";
  return `${exact ? "" : "≥ "}${formatBytes(bytes)}`;
}

export function extensionOf(node) {
  if (!node || node.type === "dir") return null;
  const match = node.name.match(/(\.tar)?\.[a-z0-9]{1,8}$/i);
  return match ? match[0].toLowerCase() : null;
}

// --- Download commands -------------------------------------------------------
//
// Every command uses curl: it ships with Windows 10 (1803+) and 11 as
// curl.exe, with macOS, and with most Linux distributions, so nothing needs
// installing. In Windows PowerShell 5.1 a bare "curl" is an alias for
// Invoke-WebRequest, hence "curl.exe" on Windows; it also works in cmd.
//   -f       fail on an HTTP error instead of saving the error page
//   -L       follow redirects
//   -C -     resume a partial download when the same command is run again
//   --create-dirs  recreate the folder layout (folder downloads)
//   -K       read the URLs and file names from a curl config (folder lists)
// No comment lines, so a block pastes as-is into bash, zsh, PowerShell or cmd.
//
// curl cannot walk a directory listing, so each subfolder is downloaded from
// a file list the CIC backend builds live (/api/repo/manifest): every file
// below that folder as a curl config, read by "-K". On Linux/macOS the list is
// piped straight in; on Windows it is saved first, because Windows
// PowerShell 5.1 can re-encode a pipe between programs (adding a byte-order
// mark curl rejects), and two plain lines also work in cmd.
export const MAX_FOLDER_FILES = 200;

/** Single-quoted for bash/zsh: nothing inside is expanded. */
function quoteUnix(text) {
  return `'${text.replace(/'/g, "'\\''")}'`;
}

/** Characters Windows forbids in file names, plus ones PowerShell or cmd expand. */
function windowsSafe(name) {
  return name.replace(/[\\:*?"<>|$`%]/g, "_");
}

/** URLs from Apache are already percent-encoded; encode what a shell could still read. */
function shellSafeUrl(url) {
  return url.replace(
    /[\s"'`$]/g,
    (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
}

function curlLine(target, url, shell) {
  if (shell === "windows") {
    const name = target.split("/").map(windowsSafe).join("/");
    return `curl.exe -fL -C - -o "${name}" "${shellSafeUrl(url)}"`;
  }
  return `curl -fL -C - -o ${quoteUnix(target)} ${quoteUnix(shellSafeUrl(url))}`;
}

function manifestUrl(path, shell) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const query = `path=${encodeURIComponent(path)}${shell === "windows" ? "&os=windows" : ""}`;
  return shellSafeUrl(`${origin}/api/repo/manifest?${query}`);
}

/** Lines that download `dir` with everything below it into ./<dir name>/. */
function folderLines(dir, shell) {
  const url = manifestUrl(dir.path, shell);
  if (shell === "windows") {
    const list = `${windowsSafe(dir.name || "swrepo")}.swrepo.txt`;
    return [
      `curl.exe -fsS -o "${list}" "${url}"`,
      `curl.exe -fL -C - --create-dirs -K "${list}"`,
    ];
  }
  return [`curl -fsS ${quoteUnix(url)} | curl -fL -C - --create-dirs -K -`];
}

/**
 * Commands that download a file, or a folder, from swrepo into the current
 * directory. A folder gets one command per subfolder (each fetching that
 * subfolder's full contents, however deep) and one per loose file.
 * Returns { lines, note }: note explains anything the commands leave out.
 */
export function downloadPlan(node, shell) {
  if (!node?.url) return { lines: [], note: null };
  if (node.type !== "dir") {
    return { lines: [curlLine(node.name, node.url, shell)], note: null };
  }
  // Not listed yet: one command for the whole folder.
  if (node.childrenOmitted) {
    return { lines: folderLines(node, shell), note: null };
  }
  const children = node.children ?? [];
  const folders = children.filter((child) => child.type === "dir");
  const files = children.filter((child) => child.type !== "dir");
  const lines = [
    ...folders.flatMap((child) => folderLines(child, shell)),
    ...files
      .slice(0, MAX_FOLDER_FILES)
      .map((child) => curlLine(child.name, child.url, shell)),
  ];
  const notes = [];
  if (!lines.length) notes.push("This folder is empty.");
  if (files.length > MAX_FOLDER_FILES) {
    notes.push(
      `Showing the first ${MAX_FOLDER_FILES} of ${files.length.toLocaleString("en-IN")} loose files.`,
    );
  }
  return { lines, note: notes.join(" ") || null };
}
