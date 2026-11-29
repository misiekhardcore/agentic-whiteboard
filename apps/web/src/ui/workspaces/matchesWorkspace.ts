/**
 * Comparison for the index's search field. Case and diacritics are folded, so
 * "zazolc" finds "Zażółć" and "cafe" finds "Café": a person should not have to
 * reproduce the accents to find their own workspace.
 */
/**
 * Letters that carry a mark but do not decompose into base plus combining mark,
 * so NFD alone cannot fold them (Polish ".", Nordic "ø"). Nobody types them
 * into a search field to find their own workspace.
 */
const FOLDED_LETTERS: Record<string, string> = {
  ł: "l",
  ø: "o",
  đ: "d",
  ð: "d",
  þ: "th",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ı: "i",
};

export function normalizeSearchValue(value: string): string {
  return (
    value
      .normalize("NFD")
      // Every combining mark, not only the ones Unicode classifies as diacritics:
      // "ż" decomposes into "z" plus a dot above, which the search must also drop.
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .trim()
      .replace(/[łøđðþßæœı]/g, (letter) => FOLDED_LETTERS[letter] ?? letter)
  );
}

export function matchesWorkspace(
  query: string,
  workspace: { name: string; description: string | null },
): boolean {
  const needle = normalizeSearchValue(query);
  if (needle === "") return true;

  return (
    normalizeSearchValue(workspace.name).includes(needle) ||
    normalizeSearchValue(workspace.description ?? "").includes(needle)
  );
}
