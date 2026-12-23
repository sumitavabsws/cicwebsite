import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";

// Space around the highlighted element, between it and the card, and at the
// window's edges; the card's width.
const PAD = 8;
const GAP = 14;
const EDGE = 12;
const CARD_WIDTH = 340;

/** The element a step points at, if it is on screen in this layout. */
export function tourTarget(key) {
  const element = document.querySelector(`[data-tour="${key}"]`);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? element : null;
}

function sameBox(a, b) {
  return (
    a &&
    b &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height &&
    a.vw === b.vw &&
    a.vh === b.vh
  );
}

/** Below the target if it fits, else above, right, left; else over it. */
function placeCard(box, height) {
  const { vw, vh } = box;
  const width = Math.min(CARD_WIDTH, vw - 2 * EDGE);
  const clampX = (x) => Math.max(EDGE, Math.min(x, vw - width - EDGE));
  const clampY = (y) => Math.max(EDGE, Math.min(y, vh - height - EDGE));
  const centreX = clampX(box.left + box.width / 2 - width / 2);
  // Beside a tall target, line up with its top rather than its middle.
  const centreY =
    box.height > vh * 0.6
      ? clampY(Math.max(box.top, EDGE))
      : clampY(box.top + box.height / 2 - height / 2);
  const below = vh - (box.top + box.height) - PAD;
  const above = box.top - PAD;
  const right = vw - (box.left + box.width) - PAD;
  const left = box.left - PAD;
  if (below >= height + GAP + EDGE)
    return { top: box.top + box.height + PAD + GAP, left: centreX, width };
  if (above >= height + GAP + EDGE)
    return { top: box.top - PAD - GAP - height, left: centreX, width };
  if (right >= width + GAP + EDGE)
    return { top: centreY, left: box.left + box.width + PAD + GAP, width };
  if (left >= width + GAP + EDGE)
    return { top: centreY, left: box.left - PAD - GAP - width, width };
  // A target taller than the window (the file list): sit inside its top.
  return { top: clampY(Math.max(box.top, 0) + 3 * EDGE), left: centreX, width };
}

/**
 * A step-by-step tour: each step dims the page except one element (found by
 * its data-tour attribute) and explains it in a card beside it.
 *
 * onFinish("never") when the user asks not to see it again, otherwise
 * onFinish("again") - also on Esc or the close button.
 */
export default function RepoTour({ steps, onFinish }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState(null);
  const [cardHeight, setCardHeight] = useState(220);
  const cardRef = useRef(null);
  const nextRef = useRef(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  // Bring the step's element into view, then follow it while it scrolls.
  useEffect(() => {
    const element = tourTarget(step.target);
    if (element) {
      const tall =
        element.getBoundingClientRect().height > window.innerHeight * 0.6;
      // Keep the page's header in sight above a tall target.
      element.style.scrollMarginTop = tall ? "120px" : "";
      element.scrollIntoView({
        block: tall ? "start" : "center",
        behavior: "smooth",
      });
    }
    let frame;
    const follow = () => {
      const rect = tourTarget(step.target)?.getBoundingClientRect();
      const next = rect
        ? {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            vw: window.innerWidth,
            vh: window.innerHeight,
          }
        : null;
      setBox((current) => (sameBox(current, next) ? current : next));
      frame = requestAnimationFrame(follow);
    };
    follow();
    nextRef.current?.focus({ preventScroll: true });
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight;
    if (height && height !== cardHeight) setCardHeight(height);
    // The card's height changes with the step's text and the window's width.
  }, [index, cardHeight, box?.vw]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onFinish("again");
      } else if (event.key === "ArrowRight" && !last) {
        setIndex((current) => current + 1);
      } else if (event.key === "ArrowLeft") {
        setIndex((current) => Math.max(0, current - 1));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [last, onFinish]);

  const card = box
    ? placeCard(box, cardHeight)
    : {
        top: Math.max(EDGE, window.innerHeight / 2 - cardHeight / 2),
        left: Math.max(EDGE, window.innerWidth / 2 - CARD_WIDTH / 2),
        width: Math.min(CARD_WIDTH, window.innerWidth - 2 * EDGE),
      };

  const button =
    "rounded-xl px-4 py-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50";

  return (
    <div
      className="fixed inset-0 z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="repo-tour-title"
      aria-describedby="repo-tour-text"
    >
      {/* Catches clicks: the page underneath is for looking at during the tour. */}
      <div className="absolute inset-0" />
      {box ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-2xl ring-2 ring-emerald-400 transition-all duration-300 ease-out"
          style={{
            top: box.top - PAD,
            left: box.left - PAD,
            width: box.width + 2 * PAD,
            height: box.height + 2 * PAD,
            boxShadow: "0 0 0 9999px rgba(2, 6, 23, 0.62)",
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-950/60" aria-hidden="true" />
      )}

      <div
        ref={cardRef}
        className="absolute rounded-2xl border border-[var(--repo-line)] bg-[var(--repo-panel)] p-5 text-[var(--repo-text-2)] shadow-2xl transition-[top,left] duration-300 ease-out"
        style={card}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--repo-accent)]">
            {index + 1} of {steps.length}
          </span>
          <button
            type="button"
            onClick={() => onFinish("again")}
            className="rounded-lg p-1 text-[var(--repo-faint)] hover:text-[var(--repo-text)]"
            aria-label="Close the tour"
            title="Close (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <h2
          id="repo-tour-title"
          className="mt-2 text-lg font-bold text-[var(--repo-text)]"
        >
          {step.title}
        </h2>
        <p
          id="repo-tour-text"
          className="mt-1.5 text-[15px] leading-relaxed text-[var(--repo-muted)]"
        >
          {step.text}
        </p>

        <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
          {steps.map((item, dot) => (
            <span
              key={item.target}
              className={`h-1.5 rounded-full transition-all ${
                dot === index
                  ? "w-5 bg-emerald-400"
                  : "w-1.5 bg-[var(--repo-line-strong)]"
              }`}
            />
          ))}
        </div>

        {last ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-[var(--repo-text-2)]">
              Show this tour on your next visit?
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onFinish("never")}
                className={`${button} bg-gradient-to-r from-emerald-400 to-teal-300 text-slate-950`}
              >
                Don’t show again
              </button>
              <button
                ref={nextRef}
                type="button"
                onClick={() => onFinish("again")}
                className={`${button} border border-[var(--repo-line)] hover:border-[var(--repo-line-strong)] hover:text-[var(--repo-text)]`}
              >
                Show it next time
              </button>
            </div>
            {index > 0 ? (
              <button
                type="button"
                onClick={() => setIndex(index - 1)}
                className="text-sm text-[var(--repo-faint)] hover:text-[var(--repo-text-2)]"
              >
                ← Back
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIndex(index - 1)}
              disabled={index === 0}
              className={`${button} text-[var(--repo-muted)] hover:text-[var(--repo-text)] disabled:invisible`}
            >
              Back
            </button>
            <button
              ref={nextRef}
              type="button"
              onClick={() => setIndex(index + 1)}
              className={`${button} bg-gradient-to-r from-emerald-400 to-teal-300 text-slate-950`}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
