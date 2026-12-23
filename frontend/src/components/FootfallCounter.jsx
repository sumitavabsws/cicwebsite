import { createContext, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Users } from "lucide-react";
import { apiRequest } from "../lib/api";

const FootfallContext = createContext(null);
const visitorKey = "cic-footfall-visitor-v1";

export function FootfallProvider({ children }) {
  const [counts, setCounts] = useState(null);
  const { pathname } = useLocation();
  const isAdmin = pathname.startsWith("/admin");

  useEffect(() => {
    if (isAdmin) return;
    let active = true;
    // IST day of the last recorded visit; later refreshes only read counts until the day changes.
    let recordedDay = null;
    async function refresh() {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      let visitorId;
      try {
        visitorId = localStorage.getItem(visitorKey);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId || "")) {
          visitorId = typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (digit) =>
                (Number(digit) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(digit) / 4)))).toString(16),
              );
          localStorage.setItem(visitorKey, visitorId);
        }
      } catch {
        // Show totals without counting when persistent browser storage is unavailable.
        visitorId = null;
      }
      try {
        const shouldRecord = visitorId && recordedDay !== today;
        const result = await apiRequest("/footfall", shouldRecord
          ? { method: "POST", body: { visitor_id: visitorId } }
          : {});
        if (shouldRecord) recordedDay = today;
        if (active) setCounts(result);
      } catch {
        if (active) setCounts(null);
      }
    }
    refresh();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 60000);
    return () => { active = false; clearInterval(interval); };
  }, [isAdmin]);

  return <FootfallContext.Provider value={counts}>{children}</FootfallContext.Provider>;
}

export default function FootfallCounter() {
  const counts = useContext(FootfallContext);
  return (
    <div className="mx-auto mt-8 max-w-6xl px-4 sm:px-6">
      <div className="flex flex-col gap-4 border-t border-white/15 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-cyan-300/10 p-3 text-cyan-200"><Users size={22} aria-hidden="true" /></span>
          <div>
            <p className="text-sm font-semibold text-white">Website Footfall</p>
            <p className="mt-1 text-xs text-blue-200">Counting since 1st December 2026 · IST</p>
          </div>
        </div>
        <div className="flex gap-8" title="Each browser is counted once per day. Repeat visits on another day count again.">
          <div><p className="text-xs text-blue-200">Total visits</p><p className="mt-1 text-2xl font-semibold tabular-nums text-white">{counts ? counts.total.toLocaleString("en-IN") : "—"}</p></div>
          <div><p className="text-xs text-blue-200">Today</p><p className="mt-1 text-2xl font-semibold tabular-nums text-cyan-200">{counts ? counts.today.toLocaleString("en-IN") : "—"}</p></div>
        </div>
      </div>
      <p className="mt-3 text-xs text-blue-200/80">{counts ? "One visit per browser per day." : "Visitor count currently unavailable."}</p>
    </div>
  );
}
