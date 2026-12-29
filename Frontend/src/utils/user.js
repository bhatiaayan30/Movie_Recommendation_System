export function getUserInitial(name, email = "") {
  for (const raw of [name, email]) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const firstWord = trimmed.split(/\s+/)[0];
    const chars = Array.from(firstWord);
    const firstChar = chars.find((ch) => /[\p{L}\p{N}]/u.test(ch)) || chars[0];
    if (firstChar) return firstChar.toLocaleUpperCase();
  }
  return "";
}
