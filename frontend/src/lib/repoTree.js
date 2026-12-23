// Immutable helpers for the swrepo tree served by /api/repo.
// Folder paths look like "/MATLAB/Matlab2026B/"; the root is "/".

export function segments(path) {
  return (path || "").split("/").filter(Boolean);
}

export function parentPath(path) {
  const parts = segments(path);
  return parts.length
    ? `/${parts
        .slice(0, -1)
        .map((part) => `${part}/`)
        .join("")}`
    : null;
}

export function findNode(root, path) {
  let node = root;
  for (const part of segments(path)) {
    node = node?.children?.find(
      (child) => child.type === "dir" && child.name === part,
    );
    if (!node) return null;
  }
  return node ?? null;
}

/** Fresh folder data, keeping cached subfolders the fresh read did not open. */
export function carryOver(fresh, cached) {
  if (!fresh || fresh.type !== "dir") return fresh;
  if (fresh.childrenOmitted || !fresh.children) {
    if (cached?.children && !cached.childrenOmitted) {
      const { childrenOmitted: _omitted, ...rest } = fresh;
      return { ...rest, children: cached.children };
    }
    return fresh;
  }
  const previous = new Map(
    (cached?.children ?? [])
      .filter((child) => child.type === "dir")
      .map((child) => [child.name, child]),
  );
  return {
    ...fresh,
    children: fresh.children.map((child) =>
      child.type === "dir" ? carryOver(child, previous.get(child.name)) : child,
    ),
  };
}

function placeholder(name, path) {
  return {
    name,
    path,
    type: "dir",
    url: null,
    modified: null,
    children: [],
    childrenOmitted: true,
  };
}

/** Root with the folder at `path` replaced by a live read of it. */
export function mergeFolder(root, path, fresh) {
  const parts = segments(path);
  const rebuild = (node, depth, currentPath) => {
    if (depth === parts.length) return carryOver(fresh, node);
    const name = parts[depth];
    const childPath = `${currentPath}${name}/`;
    const children = node.children ?? [];
    const index = children.findIndex(
      (child) => child.type === "dir" && child.name === name,
    );
    const next = rebuild(
      index >= 0 ? children[index] : placeholder(name, childPath),
      depth + 1,
      childPath,
    );
    return {
      ...node,
      children:
        index >= 0
          ? children.map((child, i) => (i === index ? next : child))
          : [...children, next],
    };
  };
  return rebuild(root ?? placeholder("", "/"), 0, "/");
}

/** Root without the folder at `path` (it was deleted on swrepo). */
export function removeFolder(root, path) {
  const parts = segments(path);
  if (!root || !parts.length) return root;
  const rebuild = (node, depth) => {
    const name = parts[depth];
    const children = node.children ?? [];
    if (depth === parts.length - 1) {
      return {
        ...node,
        children: children.filter(
          (child) => !(child.type === "dir" && child.name === name),
        ),
      };
    }
    return {
      ...node,
      children: children.map((child) =>
        child.type === "dir" && child.name === name
          ? rebuild(child, depth + 1)
          : child,
      ),
    };
  };
  return rebuild(root, 0);
}

/** Every entry currently known, depth-first, without the root itself. */
export function flatten(root) {
  const out = [];
  const walk = (node) => {
    for (const child of node.children ?? []) {
      out.push(child);
      if (child.type === "dir") walk(child);
    }
  };
  if (root) walk(root);
  return out;
}

/** Path for links: "/MATLAB/Matlab2026B/" -> "/repo/MATLAB/Matlab2026B". */
export function routeFor(path) {
  const parts = segments(path);
  return parts.length
    ? `/repo/${parts.map(encodeURIComponent).join("/")}`
    : "/repo";
}

const SWREPO_HOST = /^(?:swrepo\.iitkgp\.ac\.in|10\.3\.100\.212)$/i;

/**
 * The /repo page for a swrepo link (http://swrepo.iitkgp.ac.in/MATLAB/ → /repo/MATLAB),
 * or null when `url` doesn't point at swrepo. Files open their folder.
 */
export function repoRouteFor(url) {
  if (typeof url !== "string" || !url.trim()) return null;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (!SWREPO_HOST.test(parsed.hostname)) return null;
  let path;
  try {
    path = decodeURIComponent(parsed.pathname);
  } catch {
    path = parsed.pathname;
  }
  const folder = path.endsWith("/") ? path : path.replace(/[^/]*$/, "");
  return routeFor(folder);
}

/**
 * True when every folder below `node` has been listed, so its size and counts
 * are exact. Apache reports no folder sizes: they are sums of what was read.
 */
export function isFullyListed(node) {
  if (!node || node.type !== "dir") return true;
  if (node.childrenOmitted || node.partial) return false;
  return (node.children ?? []).every(isFullyListed);
}
