import { html } from "../core/html.js";
import { t, tn } from "../core/i18n.js";
import { state, load, save } from "../core/state.js";
import { matches, highlight } from "../core/search.js";
import { backLink, coverBand, SECTION_COVERS } from "./parts.js";
import { linkHref, safeUrl } from "../ui/links.js";

const TICKS = "il.checklist.ticks";
const open = new Set();

export function readTicks() {
  try {
    const v = JSON.parse(load(TICKS, "{}"));
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export const tickKey = (item, parent) => (parent ? `${parent.text} › ${item.text}` : item.text);

export function toggleTick(id, key, on) {
  const all = readTicks();
  const set = new Set(all[id] || []);
  if (on) set.add(key);
  else set.delete(key);
  all[id] = [...set];
  save(TICKS, JSON.stringify(all));
}

export function checklistUrl(id, key) {
  const c = state.checklists.find((x) => String(x.id) === String(id));
  for (const it of c?.items || []) {
    if (tickKey(it) === key) return safeUrl(it.url);
    for (const ch of it.children || []) if (tickKey(ch, it) === key) return safeUrl(ch.url);
  }
  return "";
}

export function toggleOpen(id, isOpen) {
  if (isOpen) open.add(id);
  else open.delete(id);
}

export function parseItems(text) {
  const items = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const sub = /^\s*[-*•]\s+|^\s{2,}/.test(line);
    const [itemText, ...notes] = line.replace(/^\s*[-*•]?\s*/, "").split("|").map((s) => s.trim());
    if (!itemText) continue;
    const item = { text: itemText, ...(notes.filter(Boolean).length ? { note: notes.filter(Boolean).join(" · ") } : {}) };
    const parent = items[items.length - 1];
    if (sub && parent) (parent.children ||= []).push(item);
    else items.push(item);
  }
  return items;
}

function item(c, it, ticked, parent, q) {
  const key = tickKey(it, parent);
  const url = safeUrl(it.url);
  return html`<li class="check-item">
    <label class="check">
      <input type="checkbox" data-action="tick" data-checklist="${c.id}" data-key="${key}" ${ticked.has(key) ? "checked" : ""} />
      <span class="check-text">${highlight(it.text, q)}</span>
    </label>
    ${url ? html`<a class="check-link" href="${linkHref(url)}" target="_blank" rel="noopener noreferrer" data-action="open-checklist-link" data-checklist="${c.id}" data-key="${key}">${t("checklists.open")} ↗</a>` : ""}
    ${it.note ? html`<p class="check-note">${it.note}</p>` : ""}
    ${it.children?.length ? html`<ul class="check-sub">${it.children.map((ch) => item(c, ch, ticked, it, q))}</ul>` : ""}
  </li>`;
}

export function checklistsView() {
  const q = state.query;
  const ticks = readTicks();
  const list = state.checklists.filter((c) => matches(q, c.title, c.description, JSON.stringify(c.items.map((i) => [i.text, i.children?.map((x) => x.text)]))));
  return html`${state.mobile ? backLink("/", t("wizard.programs")) : ""}
    ${coverBand(SECTION_COVERS.checklists, t("tab.checklists"), "", t("checklists.sub"),
      html`<button type="button" class="btn btn-primary" data-action="suggest-checklist">${t("checklists.suggest")}</button>`)}
    ${list.length
      ? html`<div class="checklists">${list.map((c) => {
          const ticked = new Set(ticks[c.id] || []);
          const done = c.items.filter((i) => ticked.has(i.text)).length;
          const complete = done === c.items.length && c.items.length > 0;
          return html`<details class="checklist${complete ? " is-complete" : ""}" data-checklist-card="${c.id}" ${open.has(c.id) || q ? "open" : ""}>
            <summary>
              <span class="checklist-title">${highlight(c.title, q)}</span>
              <span class="progress" data-progress="${c.id}">${complete ? t("checklists.ready") : tn("checklists.progress", done, { total: c.items.length })}</span>
            </summary>
            ${c.description ? html`<p class="checklist-desc">${c.description}</p>` : ""}
            <ul class="check-list">${c.items.map((it) => item(c, it, ticked, null, q))}</ul>
          </details>`;
        })}</div>`
      : html`<div class="empty"><p class="empty-title">${q ? t("search.none", { query: q }) : t("checklists.none")}</p></div>`}`;
}
