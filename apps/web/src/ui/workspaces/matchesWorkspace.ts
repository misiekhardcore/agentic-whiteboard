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
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[łøđðþßæœı]/g, (letter) => FOLDED_LETTERS[letter] ?? letter);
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
