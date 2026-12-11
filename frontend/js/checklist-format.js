const URL_RE = /https?:\/\/\S+/i;
const SUB_RE = /^(\s{2,}|\t|\s*[-*•]\s+)/;

const count = (s, ch) => s.split(ch).length - 1;

function trimLink(raw) {
  let url = raw;
  for (;;) {
    if (/[.,;:!?]$/.test(url)) url = url.slice(0, -1);
    else if (url.endsWith(")") && count(url, "(") < count(url, ")")) url = url.slice(0, -1);
    else return url;
  }
}

function withoutLink(line, start, end) {
  let before = line.slice(0, start);
  let after = line.slice(end);
  const open = before.match(/\(\s*$/);
  const close = after.match(/^\s*\)/);
  if (open && close) {
    before = before.slice(0, open.index);
    after = after.slice(close[0].length);
  }
  before = before.trimEnd();
  after = after.trimStart();
  if (!before || !after) return before + after;
  return /^[.,;:!?)]/.test(after) ? before + after : `${before} ${after}`;
}

function parseLine(raw) {
  let line = raw.replace(SUB_RE, "").trim();
  let url = "";
  const m = line.match(URL_RE);
  if (m) {
    url = trimLink(m[0]);
    line = withoutLink(line, m.index, m.index + url.length);
  }
  const parts = line
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  const item = { text: parts[0] || url };
  if (parts.length > 1) item.note = parts.slice(1).join(" · ");
  if (url) item.url = url;
  return item;
}

export function parseChecklistText(text) {
  const items = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const isSub = SUB_RE.test(raw);
    const item = parseLine(raw);
    if (!item.text) continue;
    const parent = items[items.length - 1];
    if (isSub && parent) {
      (parent.children ||= []).push(item);
    } else {
      items.push(item);
    }
  }
  return items;
}

function formatLine(item) {
  const text = item.url && item.text === item.url ? "" : item.text;
  return [text, item.note, item.url].filter(Boolean).join(" | ");
}

export function formatChecklistItems(items) {
  const lines = [];
  for (const item of items || []) {
    lines.push(formatLine(item));
    for (const child of item.children || []) lines.push(`- ${formatLine(child)}`);
  }
  return lines.join("\n");
}

const SITE_HOSTS = ["infolinks.app", "www.infolinks.app"];

export function sitePath(url, currentHost) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return "";
  }
  if (!/^https?:$/.test(u.protocol)) return "";
  const host = u.host.toLowerCase();
  return host === String(currentHost || "").toLowerCase() || SITE_HOSTS.includes(host) ? u.pathname + u.search + u.hash : "";
}

export function describeItems(items) {
  const subs = items.reduce((n, i) => n + (i.children ? i.children.length : 0), 0);
  const parts = [`${items.length} item${items.length === 1 ? "" : "s"}`];
  if (subs) parts.push(`${subs} sub-item${subs === 1 ? "" : "s"}`);
  return parts.join(", ");
}
