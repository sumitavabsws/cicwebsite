import { Component, lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

// The game and its art load only when someone finds the secret, so regular page loads are unaffected.
const PacketRunnerModal = lazy(() => import("./PacketRunnerModal"));

// The footer shows this word in binary: 01110000 01101001 01101110 01100111.
const SECRET = "ping";
let announced = false;

// If the game chunk fails to load (offline, say), close quietly instead of breaking the page.
class QuietBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function isTypingTarget(target) {
  return (
    target instanceof Element &&
    Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
  );
}

export default function PacketRunnerEasterEgg() {
  const [open, setOpen] = useState(false);
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const disabled = pathname.startsWith("/admin");
  const close = useCallback(() => setOpen(false), []);

  // Route 1: type "ping" anywhere on the page, outside form fields.
  useEffect(() => {
    if (disabled || open) return undefined;
    let typed = "";
    function onKeyDown(event) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (isTypingTarget(event.target)) {
        typed = "";
        return;
      }
      if (event.key.length !== 1) return;
      typed = (typed + event.key.toLowerCase()).slice(-SECRET.length);
      if (typed === SECRET) {
        typed = "";
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disabled, open]);

  // Route 2: add #ping to any address, for phones where there is no keyboard to type on.
  useEffect(() => {
    if (disabled || hash.toLowerCase() !== `#${SECRET}`) return;
    navigate({ pathname, search }, { replace: true });
    setOpen(true);
  }, [disabled, hash, navigate, pathname, search]);

  // Route 3: developers who open the browser console.
  useEffect(() => {
    if (disabled) return undefined;
    const ping = () => {
      setOpen(true);
      return "Reply from data centre: game on.";
    };
    window.ping = ping;
    if (!announced) {
      announced = true;
      console.info(
        "%c■ → → → →%c  Lost a packet? Try ping()",
        "color:#ff2e7e;font:700 14px monospace",
        "color:inherit;font:14px monospace",
      );
    }
    return () => {
      if (window.ping === ping) delete window.ping;
    };
  }, [disabled]);

  if (!open || disabled) return null;
  return (
    <QuietBoundary onError={close}>
      <Suspense fallback={null}>
        <PacketRunnerModal onClose={close} />
      </Suspense>
    </QuietBoundary>
  );
}
