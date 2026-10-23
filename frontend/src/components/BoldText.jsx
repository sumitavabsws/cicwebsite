export default function BoldText({ children }) {
  if (typeof children !== "string") return children ?? null;

  // Render only paired bold markers; React keeps all other text escaped.
  return children.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    /^\*\*[^*]+\*\*$/.test(part) ? (
      <strong key={index} className="font-bold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  );
}
