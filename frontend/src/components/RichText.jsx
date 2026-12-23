// Lightweight notice formatting. React escapes all text; only these markers render:
//   **bold**   *italic*   __underline__   [label](https://… | mailto:…)
// Bullets are stored as plain "• " line prefixes, so they need no rendering.
const TOKEN =
  /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s()]+)\)|\*\*([^*]+)\*\*|__([^\n]+?)__|\*([^*\n]+)\*/gi;

const DEFAULT_LINK_CLASS =
  "font-semibold text-cicBlue underline underline-offset-2 transition hover:text-blue-700";

function renderRichText(text, linkClassName, keyPrefix = "") {
  const nodes = [];
  let lastIndex = 0;
  let match;
  const pattern = new RegExp(TOKEN.source, TOKEN.flags);

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const key = `${keyPrefix}${match.index}`;
    const [, linkLabel, linkUrl, bold, underline, italic] = match;

    if (linkUrl) {
      nodes.push(
        <a
          key={key}
          href={linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClassName}
        >
          {renderRichText(linkLabel, linkClassName, `${key}-`)}
        </a>,
      );
    } else if (bold !== undefined) {
      nodes.push(
        <strong key={key} className="font-bold">
          {renderRichText(bold, linkClassName, `${key}-`)}
        </strong>,
      );
    } else if (underline !== undefined) {
      nodes.push(
        <u key={key} className="underline underline-offset-2">
          {renderRichText(underline, linkClassName, `${key}-`)}
        </u>,
      );
    } else {
      nodes.push(
        <em key={key} className="italic">
          {renderRichText(italic, linkClassName, `${key}-`)}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

export default function RichText({ children, linkClassName = DEFAULT_LINK_CLASS }) {
  if (typeof children !== "string") return children ?? null;
  return renderRichText(children, linkClassName);
}
