interface MarkdownNode {
  type: string;
  children?: MarkdownNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

const pairedDelimiters: Record<string, string> = { "\\[": "\\]", "\\(": "\\)" };

function parseFormula(
  source: string,
  offset: number,
  opener: string,
  nextExcludedStart: number | undefined,
  escaped: (index: number) => boolean,
) {
  const closer = pairedDelimiters[opener] ?? opener;
  const display = opener === "\\[" || opener === "$$";
  const start = offset + opener.length;
  let end = source.indexOf(closer, start);
  while (end >= 0 && escaped(end)) end = source.indexOf(closer, end + closer.length);
  const body = end >= 0 ? source.slice(start, end) : "";
  const blocked = nextExcludedStart !== undefined && end >= nextExcludedStart;
  const badInline = !display && (body.includes("\n") || !body.trim());
  const badDollar =
    opener === "$" &&
    (/^\s|\s$/.test(body) ||
      /[\dA-Za-z_]/.test(source[end + 1] ?? "") ||
      /^\d[\d,.]*(?:\s+(?:and|to|or)\s+.*)?$/i.test(body) ||
      /^[A-Z_][A-Z_\d]*[:/]/.test(body));
  if (end < 0 || !body.trim() || blocked || badInline || badDollar) return null;
  return { body, display, next: end + closer.length };
}

/** Keep formulas out of Paseo's HTML, entity and spoiler normalization. */
export function protect(source: string, parse: (source: string) => MarkdownNode) {
  if (!source.includes("$") && !source.includes("\\[") && !source.includes("\\(")) {
    return { source, restore: (text: string) => text };
  }
  const excluded: { start: number; end: number }[] = [];
  function visit(node: MarkdownNode) {
    if (
      [
        "code",
        "inlineCode",
        "link",
        "image",
        "definition",
        "linkReference",
        "imageReference",
      ].includes(node.type)
    ) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) excluded.push({ start, end });
    } else node.children?.forEach(visit);
  }
  visit(parse(source));
  excluded.sort((a, b) => a.start - b.start);
  let prefix = "PASEOLOCALMATHTOKEN";
  while (source.includes(prefix)) prefix += "X";
  const formulas: string[] = [];
  let result = "";
  let rangeIndex = 0;
  const escaped = (at: number) => {
    let count = 0;
    while (at > 0 && source[--at] === "\\") count++;
    return count % 2 === 1;
  };
  for (let i = 0; i < source.length; ) {
    while (excluded[rangeIndex] && excluded[rangeIndex].end <= i) rangeIndex++;
    const range = excluded[rangeIndex];
    if (range && i >= range.start) {
      result += source.slice(i, range.end);
      i = range.end;
      continue;
    }
    const opener = ["\\[", "\\(", "$$", "$"].find((token) => source.startsWith(token, i));
    if (!opener || escaped(i)) {
      result += source[i++];
      continue;
    }
    const formula = parseFormula(source, i, opener, range?.start, escaped);
    if (!formula) {
      // Non-math dollars remain literal after enabling the engine's math flag.
      result += opener.startsWith("$") ? opener.replaceAll("$", "\\$") : opener;
      i += opener.length;
      continue;
    }
    const { body, display, next } = formula;
    const token = `${prefix}${formulas.length}END`;
    // MD4C requires inline delimiters to be separated from surrounding letters.
    formulas.push(display ? `$$${body}$$` : `$${body}$`);
    result += display ? `\n\n${token}\n\n` : ` ${token} `;
    i = next;
  }
  return {
    source: result,
    restore(text: string) {
      return text.replace(
        new RegExp(`${prefix}(\\d+)END`, "g"),
        (token, index) => formulas[Number(index)] ?? token,
      );
    },
  };
}

/** Keep ordinary messages on the existing synchronous Markdown path. */
export function hasMath(source: string) {
  return /(^|[^\\])\$/.test(source);
}
