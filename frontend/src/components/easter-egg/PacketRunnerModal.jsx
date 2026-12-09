import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { apiRequest } from "../../lib/api";
import { createPacketRunner, drawTrackIcon, TIPS, TRACK_ITEMS } from "./packetRunnerEngine";

const BEST_KEY = "cic-packet-runner-best-v1";
const FOUND_KEY = "cic-packet-runner-found-v1";
const UNREACHABLE = "Score not sent: the leaderboard couldn't be reached.";

function readNumber(key) {
  try {
    return Number(window.localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

function storeValue(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Storage unavailable: the game still works, only nothing is remembered.
  }
}

function cleanBoard(rows) {
  return Array.isArray(rows)
    ? rows.filter((row) => row && typeof row.ip === "string" && Number.isFinite(row.score))
    : null;
}

function useThemeKey() {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const observer = new MutationObserver(() => setIsDark(document.documentElement.classList.contains("dark")));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return isDark;
}

function TrackIcon({ kind, isDark }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) drawTrackIcon(ref.current, kind);
  }, [kind, isDark]);
  return <canvas ref={ref} aria-hidden="true" className="h-11 w-14 flex-none rounded-lg bg-slate-100 dark:bg-slate-800" />;
}

function TrackGroup({ title, items, isDark }) {
  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h4>
      <ul className="mt-2 grid gap-2">
        {items.map((item) => (
          <li key={item.kind} className="flex items-center gap-3">
            <TrackIcon kind={item.kind} isDark={isDark} />
            <p className="min-w-0 text-sm leading-snug">
              <span className="font-semibold">{item.name}</span>
              <span className="block text-slate-600 dark:text-slate-400">{item.text}</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrackGuide({ defaultOpen }) {
  const isDark = useThemeKey();
  return (
    <details open={defaultOpen} className="group mt-4 border-t border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-6">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-lg font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500 [&::-webkit-details-marker]:hidden">
        What's on the track
        <span aria-hidden="true" className="text-slate-400 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="mt-3 grid gap-5 sm:grid-cols-2">
        <TrackGroup title="Dodge these" items={TRACK_ITEMS.dodge} isDark={isDark} />
        <TrackGroup title="Jump to grab these" items={TRACK_ITEMS.grab} isDark={isDark} />
      </div>
    </details>
  );
}

export default function PacketRunnerModal({ onClose }) {
  const dialogRef = useRef(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const runRef = useRef(null);
  const overAtRef = useRef(0);
  const bestRef = useRef(readNumber(BEST_KEY));
  const [firstFind] = useState(() => !readNumber(FOUND_KEY));
  const [phase, setPhase] = useState("ready");
  const [result, setResult] = useState(null);
  const [board, setBoard] = useState(null);
  const [boardError, setBoardError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    storeValue(FOUND_KEY, 1);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/packet-runner")
      .then((response) => {
        if (active) setBoard(cleanBoard(response?.leaderboard) ?? []);
      })
      .catch(() => {
        if (active) setBoardError("The leaderboard is unavailable right now.");
      });
    return () => {
      active = false;
    };
  }, []);

  const finish = useCallback(async ({ cause, score }) => {
    overAtRef.current = performance.now();
    setPhase("over");
    const newBest = score > bestRef.current;
    if (newBest) {
      bestRef.current = score;
      storeValue(BEST_KEY, score);
      engineRef.current?.setBest(score);
    }
    setResult({ cause, score, newBest });
    const pending = runRef.current;
    runRef.current = null;
    const runId = await pending;
    if (!runId) {
      setNote(UNREACHABLE);
      return;
    }
    try {
      const response = await apiRequest(`/packet-runner/runs/${encodeURIComponent(runId)}/score`, {
        method: "POST",
        body: { score },
      });
      const rows = cleanBoard(response?.leaderboard);
      if (rows) {
        setBoard(rows);
        setBoardError("");
      }
      if (!response?.accepted) setNote("This score couldn't be verified, so it wasn't recorded.");
      else if (response.improved) setNote(`Your connection is now #${response.rank} on the leaderboard!`);
      else if (response.rank) setNote(`Your connection still holds #${response.rank}. Beat your own best to climb.`);
      else setNote("Not enough for the top 5 yet. Try again!");
    } catch {
      setNote(UNREACHABLE);
    }
  }, []);

  useEffect(() => {
    const engine = createPacketRunner({
      canvas: canvasRef.current,
      stage: stageRef.current,
      onOver: finish,
    });
    engine.setBest(bestRef.current);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [finish]);

  const start = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.start();
    setPhase("run");
    setResult(null);
    setNote("");
    runRef.current = apiRequest("/packet-runner/runs", { method: "POST" })
      .then((response) => (typeof response?.runId === "string" ? response.runId : null))
      .catch(() => null);
  }, []);

  const act = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.state === "run") engine.jump();
    // A short pause after a crash stops a held jump from skipping the tip.
    else if (performance.now() - overAtRef.current > 600) start();
  }, [start]);

  const setDuck = useCallback((value) => engineRef.current?.setDuck(value), []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    stageRef.current?.focus({ preventScroll: true });

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab") {
        const focusable = [...(dialogRef.current?.querySelectorAll('button:not([tabindex="-1"]), [tabindex="0"], summary') ?? [])];
        if (!focusable.length) return;
        const first = focusable[0];
        const lastItem = focusable[focusable.length - 1];
        if (!dialogRef.current.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && document.activeElement === lastItem) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      if (key === " " || key === "ArrowUp" || key === "w" || key === "W") {
        // Let Space still press the close button when it has focus.
        if (key === " " && event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        if (!event.repeat) act();
      } else if (key === "ArrowDown" || key === "s" || key === "S") {
        event.preventDefault();
        setDuck(true);
      }
    }
    function onKeyUp(event) {
      if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") setDuck(false);
    }
    function onBlur() {
      setDuck(false);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    };
  }, [act, onClose, setDuck]);

  const tip = result ? TIPS[result.cause] : null;
  const controlClass =
    "min-h-12 flex-1 touch-none select-none rounded-xl bg-blue-950 px-5 text-base font-semibold text-white transition active:bg-pink-500 dark:bg-cyan-200 dark:text-slate-950 dark:active:bg-pink-400 sm:flex-none";

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="packet-runner-title"
        className="max-h-[100dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-white text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100 sm:max-w-3xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 px-4 pt-4 sm:px-6 sm:pt-5">
          <div>
            <h2 id="packet-runner-title" className="text-xl font-bold sm:text-2xl">
              Packet Runner
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {firstFind ? "You found it. You're one of the curious ones. " : "Welcome back, runner. "}
              Get the packet to the data centre.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Packet Runner"
            className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X size={22} aria-hidden="true" />
          </button>
        </div>

        <div
          ref={stageRef}
          tabIndex={0}
          aria-label="Game area. Press Space or tap to jump, hold the down arrow to duck."
          className="relative mt-4 h-[clamp(200px,34vw,280px)] cursor-pointer touch-manipulation select-none border-y border-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pink-500 dark:border-slate-700"
          onPointerDown={(event) => {
            event.preventDefault();
            act();
          }}
        >
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
          {phase !== "run" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/75 p-4 text-center dark:bg-slate-900/75">
              {phase === "ready" ? (
                <>
                  <p className="text-xl font-bold sm:text-2xl">Ready to deliver?</p>
                  <p className="max-w-md text-sm sm:text-base">
                    Jump over firewalls, bugs and gaps. Duck under phishing hooks and spam. Grab VPN shields and tickets.
                  </p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Press Space or tap here to start.</p>
                </>
              ) : (
                <>
                  <p className="text-xl font-bold sm:text-2xl">{tip?.[0]}</p>
                  <p className="max-w-md text-sm sm:text-base">{tip?.[1]}</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {result?.newBest ? "New personal best! " : ""}
                    Delivered {result?.score.toFixed(1)} MB. Press Space or tap to retry.
                  </p>
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 sm:px-6">
          <button
            type="button"
            tabIndex={-1}
            className={controlClass}
            onPointerDown={(event) => {
              event.preventDefault();
              act();
            }}
          >
            Jump
          </button>
          <button
            type="button"
            tabIndex={-1}
            className={controlClass}
            onPointerDown={(event) => {
              event.preventDefault();
              setDuck(true);
              if (engineRef.current?.state !== "run") act();
            }}
            onPointerUp={() => setDuck(false)}
            onPointerLeave={() => setDuck(false)}
            onPointerCancel={() => setDuck(false)}
          >
            Duck (hold)
          </button>
          <p className="hidden text-sm text-slate-500 dark:text-slate-400 sm:block">
            Space / ↑ to jump · ↓ to duck · Esc to close
          </p>
        </div>

        <TrackGuide defaultOpen={firstFind} />

        <section className="border-t border-slate-200 px-4 pb-5 pt-4 dark:border-slate-700 sm:px-6" aria-labelledby="packet-runner-board">
          <h3 id="packet-runner-board" className="text-lg font-semibold">
            Top 5 connections
          </h3>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            One entry per IP address. Beat a score to take its place.
          </p>
          <p role="status" className="mt-2 min-h-5 text-sm font-medium text-pink-600 dark:text-pink-300">
            {note}
          </p>
          {board === null ? (
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{boardError || "Loading the leaderboard…"}</p>
          ) : board.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">No scores yet. Be the first on the board.</p>
          ) : (
            <ol className="mt-2 space-y-1">
              {board.map((row, index) => (
                <li
                  key={`${row.rank}-${row.ip}`}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 ${
                    row.you ? "bg-pink-50 dark:bg-pink-500/10" : "odd:bg-slate-50 dark:odd:bg-slate-800/50"
                  }`}
                >
                  <span className="w-5 flex-none font-bold tabular-nums">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-sm">{row.ip}</span>
                  {row.you ? (
                    <span className="flex-none rounded bg-pink-500 px-1.5 py-0.5 text-xs font-semibold text-white">You</span>
                  ) : null}
                  <span className="flex-none whitespace-nowrap font-semibold tabular-nums">{row.score.toFixed(1)} MB</span>
                </li>
              ))}
            </ol>
          )}
        </section>

      </div>
    </div>
  );
}
