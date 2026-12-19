import { html } from "../core/html.js";
import { t } from "../core/i18n.js";

const LINK_TYPES = [
  ["telegram", "Telegram"],
  ["drive", "Google Drive"],
  ["classroom", "Google Classroom"],
  ["other", "Other"],
];

const CONTENT_TYPES = [
  ["td", "TD"],
  ["cours", "Cours"],
  ["videos", "Videos"],
  ["sessions", "Sessions"],
  ["exams", "Exams"],
  ["other", "Other"],
];

export function linkTypeOptions(selected = "drive") {
  return LINK_TYPES.map(
    ([v, label]) => html`<option value="${v}" ${v === selected ? "selected" : ""}>${label}</option>`,
  );
}

export function contentTypeChecks(selected = "", name = "content") {
  const set = new Set(
    String(selected || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  return html`<fieldset class="field admin-checks">
    <legend>${t("admin.form.content")}</legend>
    <div class="admin-check-row">
      ${CONTENT_TYPES.map(
        ([v, label]) => html`<label class="admin-check">
          <input type="checkbox" name="${name}" value="${v}" ${set.has(v) ? "checked" : ""} /> ${label}
        </label>`,
      )}
    </div>
  </fieldset>`;
}

export function readContentTypes(form, name = "content") {
  return [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((el) => el.value).join(",");
}

export function modalActions(submitLabel) {
  return html`<div class="actions admin-modal-actions">
    <button type="button" class="btn" data-close>${t("action.cancel")}</button>
    <button type="submit" class="btn btn-primary">${submitLabel}</button>
  </div>`;
}

export function programTreeOptions(catalog, { programId, yearId, semesterId } = {}) {
  const programs = catalog?.programs || [];
  const prog = programs.find((p) => Number(p.id) === Number(programId)) || programs[0];
  const year = prog?.years?.find((y) => Number(y.id) === Number(yearId)) || prog?.years?.[0];
  const sem = year?.semesters?.find((s) => Number(s.id) === Number(semesterId)) || year?.semesters?.[0];
  return {
    programId: prog?.id || "",
    yearId: year?.id || "",
    semesterId: sem?.id || "",
    programOpts: programs.map(
      (p) => html`<option value="${p.id}" ${Number(p.id) === Number(prog?.id) ? "selected" : ""}>${p.name}</option>`,
    ),
    yearOpts: (prog?.years || []).map(
      (y) => html`<option value="${y.id}" ${Number(y.id) === Number(year?.id) ? "selected" : ""}>${y.name}</option>`,
    ),
    semOpts: (year?.semesters || []).map(
      (s) => html`<option value="${s.id}" ${Number(s.id) === Number(sem?.id) ? "selected" : ""}>${s.name}</option>`,
    ),
  };
}

export function coursePlacementOptions(catalog, selectedId) {
  const seen = new Set();
  const groups = [];
  for (const p of catalog?.programs || []) {
    const opts = [];
    for (const y of p.years || []) {
      for (const s of y.semesters || []) {
        for (const c of s.courses || []) {
          if (seen.has(c.id)) continue;
          seen.add(c.id);
          const sel = Number(c.id) === Number(selectedId) ? "selected" : "";
          opts.push(html`<option value="${c.id}" ${sel}>${c.name} (${c.code})</option>`);
        }
      }
    }
    if (opts.length) groups.push(html`<optgroup label="${p.name}">${opts}</optgroup>`);
  }
  return groups;
}

export function linkFormFields({ type = "drive", url = "", label = "", note = "", content = "" } = {}) {
  return html`
    <label class="field"><span>${t("admin.form.type")}</span>
      <select name="type">${linkTypeOptions(type)}</select></label>
    <label class="field"><span>${t("admin.form.url")}</span>
      <input name="url" type="url" required value="${url}" placeholder="https://…" /></label>
    <label class="field"><span>${t("admin.form.label")}</span>
      <input name="label" type="text" value="${label}" placeholder="Link" /></label>
    ${contentTypeChecks(content)}
    <label class="field"><span>${t("admin.form.note")}</span>
      <input name="note" type="text" value="${note}" /></label>`;
}

export function serviceLinkRows(links = [{}]) {
  const rows = links.length ? links : [{}];
  return html`<div class="admin-svc-links" data-svc-links>
    ${rows.map(
      (l) => html`<div class="admin-svc-link-row">
        <input type="text" name="link_label" value="${l.label || ""}" placeholder="${t("admin.form.label")}" />
        <input type="url" name="link_url" value="${l.url || ""}" placeholder="https://…" />
        <button type="button" class="btn btn-small" data-action="admin-svc-link-remove" aria-label="${t("action.remove")}">✕</button>
      </div>`,
    )}
  </div>
  <button type="button" class="btn btn-small" data-action="admin-svc-link-add">${t("admin.action.addLink")}</button>`;
}

export function readServiceLinks(form) {
  const rows = form.querySelectorAll(".admin-svc-link-row");
  const links = [];
  rows.forEach((row) => {
    const label = row.querySelector('[name="link_label"]')?.value.trim() || "";
    const url = row.querySelector('[name="link_url"]')?.value.trim() || "";
    if (!url) return;
    links.push({ label: label || "Link", url });
  });
  return links;
}

export function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
