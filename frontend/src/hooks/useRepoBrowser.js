import { useCallback, useEffect, useRef, useState } from "react";
import { mergeFolder, removeFolder } from "../lib/repoTree";

async function getJson(url, { etag, signal } = {}) {
  const started = performance.now();
  const response = await fetch(url, {
    headers: etag ? { "If-None-Match": etag } : {},
    cache: "no-store",
    signal,
  });
  const ms = Math.round(performance.now() - started);
  if (response.status === 304) return { status: 304, ms };
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return {
    status: response.status,
    ok: response.ok,
    data,
    etag: response.headers.get("ETag"),
    ms,
  };
}

/**
 * The swrepo tree, read from swrepo only when the user acts.
 *
 * The cached index draws every folder at once. Each click then reads the
 * folder clicked, and one level below it, live from swrepo and caches it:
 * opening a folder (or the page) reads that folder, selecting a folder row
 * reads that folder, and the refresh button reads the open folder again.
 * Nothing is fetched while the user sits idle.
 */
export function useRepoBrowser(path) {
  const [root, setRoot] = useState(null);
  const [indexInfo, setIndexInfo] = useState(null);
  const [access, setAccess] = useState("loading"); // loading | ok | denied | unavailable
  const [folder, setFolder] = useState({ status: "loading" }); // loading | live | stale | missing | error
  const [checking, setChecking] = useState(false);
  const etags = useRef(new Map());
  const openRead = useRef(null);
  const inspectRead = useRef(null);
  const pathRef = useRef(path);

  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  useEffect(() => {
    const controller = new AbortController();
    getJson("/api/repo/index?depth=4", { signal: controller.signal })
      .then((result) => {
        if (result.status === 403) {
          setAccess("denied");
        } else if (result.ok) {
          const { root: tree, ...info } = result.data;
          setRoot(tree);
          setIndexInfo(info);
          setAccess("ok");
        } else {
          setAccess("unavailable");
        }
      })
      .catch((error) => {
        if (error.name !== "AbortError") setAccess("unavailable");
      });
    return () => controller.abort();
  }, []);

  /** Read `target` (and one level below) from swrepo and merge it into the tree. */
  const read = useCallback(async (target, signal) => {
    const result = await getJson(
      `/api/repo/list?path=${encodeURIComponent(target)}&depth=2`,
      { etag: etags.current.get(target), signal },
    );
    if (result.status === 304) {
      // Unchanged since the last read of this folder; the tree already has it.
      const stale = etags.current.get(target)?.endsWith('-stale"');
      return { status: stale ? "stale" : "live" };
    }
    if (result.ok) {
      const { node, stale, refreshError } = result.data;
      if (result.etag) etags.current.set(target, result.etag);
      setRoot((previous) => mergeFolder(previous, target, node));
      setAccess("ok");
      return { status: stale ? "stale" : "live", error: refreshError };
    }
    if (result.status === 404) {
      etags.current.delete(target);
      setRoot((previous) => removeFolder(previous, target));
      return { status: "missing" };
    }
    if (result.status === 403) {
      setAccess("denied");
      return { status: "error" };
    }
    return {
      status: "error",
      error: result.data?.detail || "The repository could not be reached.",
    };
  }, []);

  /** Read the open folder; drives the live/stale/missing status. */
  const readOpenFolder = useCallback(
    async (target) => {
      openRead.current?.abort();
      const controller = new AbortController();
      openRead.current = controller;
      setChecking(true);
      try {
        const outcome = await read(target, controller.signal);
        if (!controller.signal.aborted && target === pathRef.current) {
          setFolder({ ...outcome, checkedAt: Date.now() });
        }
      } catch (error) {
        if (error.name === "AbortError") return;
        setFolder((previous) => ({
          ...previous,
          status: "error",
          error: "The CIC server could not be reached.",
        }));
      } finally {
        if (openRead.current === controller) setChecking(false);
      }
    },
    [read],
  );

  const ready = access === "ok" || access === "unavailable";

  // Opening a folder (a click on it, a breadcrumb, back/forward) reads it once.
  useEffect(() => {
    if (!ready) return undefined;
    setFolder({ status: "loading" });
    readOpenFolder(path);
    return () => openRead.current?.abort();
  }, [path, ready, readOpenFolder]);

  /** The refresh button: read the open folder again. */
  const refresh = useCallback(
    () => readOpenFolder(pathRef.current),
    [readOpenFolder],
  );

  /** Selecting a folder row: read that folder so its details are current. */
  const inspect = useCallback(
    async (target) => {
      if (!ready || target === pathRef.current) return;
      inspectRead.current?.abort();
      const controller = new AbortController();
      inspectRead.current = controller;
      try {
        await read(target, controller.signal);
      } catch {
        // A failed side read changes nothing; opening the folder retries.
      }
    },
    [ready, read],
  );

  return { root, indexInfo, access, folder, checking, refresh, inspect };
}
