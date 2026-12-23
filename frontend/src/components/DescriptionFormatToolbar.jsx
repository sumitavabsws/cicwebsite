import { Italic, Link2, List, Underline } from "lucide-react";

// Markers must match components/RichText.jsx.
const BULLET = "• ";
const SAFE_LINK = /^(?:https?:\/\/|mailto:)[^\s()]+$/i;

function wrapLines(text, start, end, marker, placeholder) {
  const selected = text.slice(start, end);
  if (!selected) {
    const inserted = `${marker}${placeholder}${marker}`;
    return {
      text: text.slice(0, start) + inserted + text.slice(end),
      selectionStart: start + marker.length,
      selectionEnd: start + marker.length + placeholder.length,
    };
  }

  // Markers cannot span lines, so each line is wrapped separately; spaces stay outside.
  const formatted = selected
    .split("\n")
    .map((line) => {
      const [, lead, core, trail] = line.match(/^(\s*)(.*?)(\s*)$/);
      if (!core) return line;
      const isWrapped =
        core.length > marker.length * 2 &&
        core.startsWith(marker) &&
        core.endsWith(marker) &&
        !(marker === "*" && core.startsWith("**"));
      return isWrapped
        ? lead + core.slice(marker.length, -marker.length) + trail
        : lead + marker + core + marker + trail;
    })
    .join("\n");

  return {
    text: text.slice(0, start) + formatted + text.slice(end),
    selectionStart: start,
    selectionEnd: start + formatted.length,
  };
}

function toggleBullets(text, start, end) {
  const blockStart = text.lastIndexOf("\n", start - 1) + 1;
  const lastChar = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const nextBreak = text.indexOf("\n", lastChar);
  const blockEnd = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(blockStart, blockEnd).split("\n");
  const filled = lines.filter((line) => line.trim());
  const removing = filled.length > 0 && filled.every((line) => line.startsWith(BULLET));

  const formatted = lines
    .map((line) => {
      if (removing) return line.startsWith(BULLET) ? line.slice(BULLET.length) : line;
      if (!line.trim()) return lines.length === 1 ? BULLET : line;
      return line.startsWith(BULLET) ? line : BULLET + line;
    })
    .join("\n");

  return {
    text: text.slice(0, blockStart) + formatted + text.slice(blockEnd),
    selectionStart: blockStart,
    selectionEnd: blockStart + formatted.length,
  };
}

function normalizeLink(rawValue) {
  const value = rawValue.trim();
  if (!value || /\s/.test(value)) return null;
  let url = value;
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(value)) url = `mailto:${value}`;
  else if (!/^[a-z][a-z\d+.-]*:/i.test(value)) url = `https://${value}`;
  // Parentheses would end the [label](url) marker early.
  url = url.replace(/\(/g, "%28").replace(/\)/g, "%29");
  return SAFE_LINK.test(url) ? url : null;
}

function insertLink(text, start, end, url) {
  const label =
    text.slice(start, end).replace(/\s*\n\s*/g, " ").replace(/[[\]]/g, "").trim() ||
    url.replace(/^mailto:/i, "");
  const inserted = `[${label}](${url})`;
  return {
    text: text.slice(0, start) + inserted + text.slice(end),
    selectionStart: start + inserted.length,
    selectionEnd: start + inserted.length,
  };
}

const BUTTON_CLASS =
  "inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-cicBlue hover:text-cicBlue focus:outline-none focus-visible:ring-2 focus-visible:ring-cicBlue/40";

export default function DescriptionFormatToolbar({ textareaRef, value, onChange }) {
  const apply = (format) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { selectionStart: start, selectionEnd: end } = textarea;
    let result;

    if (format === "bullets") result = toggleBullets(value, start, end);
    else if (format === "italic") result = wrapLines(value, start, end, "*", "italic text");
    else if (format === "underline") result = wrapLines(value, start, end, "__", "underlined text");
    else {
      const entered = window.prompt(
        "Enter the link address (for example https://cic.iitkgp.ac.in or an email address):",
        "https://",
      );
      if (entered === null) return;
      const url = normalizeLink(entered);
      if (!url) {
        window.alert("Please enter a valid web address (https://…) or email address without spaces.");
        textarea.focus();
        return;
      }
      result = insertLink(value, start, end, url);
    }

    onChange(result.text);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Description formatting">
        <button type="button" onClick={() => apply("bullets")} className={BUTTON_CLASS} title="Bullet list: add or remove bullets on the selected lines">
          <List className="h-4 w-4" aria-hidden="true" /> Bullets
        </button>
        <button type="button" onClick={() => apply("italic")} className={BUTTON_CLASS} title="Italic: *text*">
          <Italic className="h-4 w-4" aria-hidden="true" /> Italic
        </button>
        <button type="button" onClick={() => apply("underline")} className={BUTTON_CLASS} title="Underline: __text__">
          <Underline className="h-4 w-4" aria-hidden="true" /> Underline
        </button>
        <button type="button" onClick={() => apply("link")} className={BUTTON_CLASS} title="Link: [text](https://…)">
          <Link2 className="h-4 w-4" aria-hidden="true" /> Link
        </button>
      </div>
      <p className="text-xs font-normal text-slate-500">
        Select text, then choose a format. Clicking Italic or Underline again on the formatted text removes it. Bold is still written as **text**.
      </p>
    </div>
  );
}
