import { Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext";

function ThemeToggle() {
  const { isDark, toggleTheme } = useTheme();
  const nextTheme = isDark ? "light" : "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${nextTheme} theme`}
      aria-pressed={isDark}
      title={`Switch to ${nextTheme} theme`}
      className="group inline-flex min-h-9 items-center gap-2 rounded-full border border-white/20 bg-white/5 px-2 py-1 text-blue-100 transition hover:border-cyan-300/60 hover:bg-white/10 hover:text-white"
    >
      <span className="relative h-6 w-11 rounded-full bg-slate-700 shadow-inner ring-1 ring-white/15 transition group-hover:ring-cyan-200/50">
        <span
          className={`absolute top-0.5 flex h-5 w-5 items-center justify-center rounded-full shadow-md transition-transform duration-300 ${
            isDark
              ? "translate-x-5 bg-cyan-200 text-slate-950"
              : "translate-x-0.5 bg-amber-300 text-slate-900"
          }`}
        >
          {isDark ? (
            <Moon className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Sun className="h-3 w-3" aria-hidden="true" />
          )}
        </span>
      </span>
      <span className="hidden whitespace-nowrap font-semibold sm:inline">
        {isDark ? "Dark" : "Light"}
      </span>
    </button>
  );
}

export default ThemeToggle;
