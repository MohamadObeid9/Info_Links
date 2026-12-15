import { esc, raw } from "./html.js";

export function fold(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase();
}

const tokens = (q) => fold(q).split(/\s+/).filter(Boolean);

export function matches(query, ...fields) {
  const words = tokens(query);
  if (!words.length) return true;
  const hay = fields.map(fold).join(" ");
  return words.every((w) => hay.includes(w));
}

export function score(query, code, name) {
  const q = fold(query).trim();
  const c = fold(code);
  if (!q) return 0;
  if (c === q) return 0;
  if (c.startsWith(q)) return 1;
  if (c.includes(q)) return 2;
  return fold(name).startsWith(q) ? 3 : 4;
}

export function highlight(text, query) {
  const source = String(text || "");
  const words = tokens(query);
  if (!words.length) return raw(esc(source));
  const folded = fold(source);
  if (folded.length !== source.length) return raw(esc(source));
  const hits = new Array(source.length).fill(false);
  for (const w of words) {
    let i = folded.indexOf(w);
    while (i !== -1) {
      hits.fill(true, i, i + w.length);
      i = folded.indexOf(w, i + 1);
    }
  }
  let out = "";
  let open = false;
  for (let i = 0; i < source.length; i++) {
    if (hits[i] && !open) {
      out += "<mark>";
      open = true;
    } else if (!hits[i] && open) {
      out += "</mark>";
      open = false;
    }
    out += esc(source[i]);
  }
  if (open) out += "</mark>";
  return raw(out);
}

export function searchCourses(catalog, query) {
  const seen = new Set();
  return catalog.placements
    .filter((p) => matches(query, p.code, p.name))
    .filter((p) => (seen.has(p.id) ? false : seen.add(p.id)))
    .sort((a, b) => score(query, a.code, a.name) - score(query, b.code, b.name) || a.code.localeCompare(b.code));
}
