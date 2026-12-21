export function parseTerms(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && !l.startsWith('#'));
}

export function findTerms(files, terms) {
  const hits = [];
  for (const { path, text } of files) {
    if (text.includes('\u0000')) continue;
    text.split(/\r?\n/).forEach((line, i) => {
      const lower = line.toLowerCase();
      for (const term of terms) {
        if (lower.includes(term)) hits.push({ path, line: i + 1, term, text: line.trim() });
      }
    });
  }
  return hits;
}
