import { html } from "../core/html.js";
import { t, tn } from "../core/i18n.js";
import { navigate } from "../core/router.js";
import { etiquette, coverBand, SECTION_COVERS, coursesIn } from "./parts.js";
import { ApiError } from "../core/api.js";
import { openModal, closeModal } from "../ui/modal.js";
import { toast } from "../ui/toast.js";
import {
  ADMIN_TOKEN_KEY,
  PAGE_SIZE,
  adminToken,
  clearAdminToken,
  adminRequest,
  sb,
  asList,
  isValidUrl,
  parseContributionNote,
} from "../admin/api.js";
import {
  programTreeOptions,
  coursePlacementOptions,
  linkFormFields,
  readContentTypes,
  modalActions,
  serviceLinkRows,
  readServiceLinks,
  toLocalInput,
} from "../admin/forms.js";
import { analyticsView } from "../admin/analytics.js";

export { adminToken, clearAdminToken };

export const adminGate = { email: "", password: "", error: "", sending: false };

export const adminDash = {
  tab: "courses",
  error: "",
  loading: false,
  rows: [],
  summary: null,
  offset: 0,
  hasNext: false,
  search: "",
  expanded: new Set(),
  busy: false,
  range: "7",
  series: "visitors",
  linksScope: "today",
  more: new Set(),
};

let ui = { softReload: async () => {}, paint: () => {}, catalog: () => null };
let pendingConfirm = null;
const studentDirectory = new Map();
let directoryLoaded = false;
let directoryInflight = null;

export function bindAdminUi(fns) {
  ui = { ...ui, ...fns };
}

function paint() {
  ui.paint();
}

async function afterWrite(message) {
  closeModal();
  if (message) toast(message);
  await ui.softReload();
  await loadAdminTab();
  paint();
}

async function runSafe(fn, okMessage) {
  if (adminDash.busy) return;
  adminDash.busy = true;
  try {
    await fn();
    if (okMessage) await afterWrite(okMessage);
    else {
      await ui.softReload();
      await loadAdminTab();
      paint();
    }
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      clearAdminToken();
      navigate("/admin-gate", { replace: true });
      paint();
      return;
    }
    toast(err.message || t("error.network"), { error: true });
  } finally {
    adminDash.busy = false;
  }
}

function confirmAction(message, onConfirm, { confirmLabel, danger = true } = {}) {
  pendingConfirm = onConfirm;
  openModal({
    title: t("admin.confirm.title"),
    body: html`<p class="admin-confirm-copy">${message}</p>
      <div class="actions admin-modal-actions">
        <button type="button" class="btn" data-close>${t("action.cancel")}</button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-action="admin-confirm-ok">
          ${confirmLabel || t("action.delete")}
        </button>
      </div>`,
  });
}

export async function adminLogin() {
  adminGate.sending = true;
  adminGate.error = "";
  try {
    const data = await adminRequest("/api/auth/login", {
      method: "POST",
      body: { email: adminGate.email.trim(), password: adminGate.password },
    });
    if (!data?.token) throw new ApiError(500, "no token");
    localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
    adminGate.password = "";
    navigate("/admin");
  } catch (err) {
    adminGate.error = err.message || t("admin.gate.error");
  } finally {
    adminGate.sending = false;
  }
}

export function adminLogout() {
  clearAdminToken();
  navigate("/admin-gate");
}

const TABS = [
  ["courses", "admin.tab.courses", "📚"],
  ["extra", "admin.tab.extra", "📦"],
  ["feedback", "admin.tab.feedback", "⭐"],
  ["reports", "admin.tab.reports", "🚩"],
  ["contributions", "admin.tab.contributions", "➕"],
  ["students", "admin.tab.students", "👤"],
  ["analytics", "admin.tab.analytics", "📈"],
  ["services", "admin.tab.services", "🤝"],
];

export function setAdminTab(tab) {
  if (!TABS.some(([id]) => id === tab)) return;
  adminDash.tab = tab;
  adminDash.error = "";
  adminDash.rows = [];
  adminDash.summary = null;
  adminDash.offset = 0;
  adminDash.hasNext = false;
  adminDash.search = "";
}

function catalog() {
  return ui.catalog() || { programs: [], extraSections: [], placements: [] };
}

function findCourse(courseId, placementId) {
  for (const p of catalog().programs || []) {
    for (const y of p.years || []) {
      for (const s of y.semesters || []) {
        for (const c of s.courses || []) {
          if (Number(c.id) !== Number(courseId)) continue;
          if (placementId && Number(c.placementId) !== Number(placementId)) continue;
          return c;
        }
      }
    }
  }
  return null;
}

function findLink(linkId) {
  for (const p of catalog().programs || []) {
    for (const y of p.years || []) {
      for (const s of y.semesters || []) {
        for (const c of s.courses || []) {
          const link = (c.links || []).find((l) => Number(l.id) === Number(linkId));
          if (link) return { link, course: c };
        }
      }
    }
  }
  return null;
}

function nextDisplayOrder(courseId) {
  let max = 0;
  for (const p of catalog().programs || []) {
    for (const y of p.years || []) {
      for (const s of y.semesters || []) {
        for (const c of s.courses || []) {
          if (Number(c.id) !== Number(courseId)) continue;
          for (const l of c.links || []) max = Math.max(max, l.display_order || 0);
        }
      }
    }
  }
  return max + 1;
}

function studentHandle(user) {
  if (!user) return "";
  return user.handle || `${user.first_name || ""}_${user.last_name || ""}_${user.number ?? ""}`.replace(/^_|_$/g, "");
}

async function loadStudentDirectory() {
  if (directoryLoaded) return studentDirectory;
  if (directoryInflight) return directoryInflight;
  directoryInflight = (async () => {
    try {
      for (let page = 0; page < 20; page++) {
        const rows = asList(await adminRequest(`/api/admin/users?limit=100&offset=${page * 100}`), ["users"]);
        for (const user of rows) {
          if (user?.id != null) studentDirectory.set(Number(user.id), studentHandle(user));
        }
        if (rows.length < 100) break;
      }
      directoryLoaded = true;
    } catch {
      /* inbox still works with the numeric id */
    } finally {
      directoryInflight = null;
    }
    return studentDirectory;
  })();
  return directoryInflight;
}

function senderLine(userId) {
  if (userId == null || userId === "") return html`<p class="admin-muted">${t("admin.sender.none")}</p>`;
  const handle = studentDirectory.get(Number(userId));
  return html`<p class="admin-muted">${t("admin.sender", { handle: handle || `#${userId}` })}</p>`;
}

function searchBar(placeholderKey) {
  return html`<label class="admin-search"><span class="sr-only">${t(placeholderKey)}</span>
    <input type="search" name="admin-search" data-draft="admin-search" value="${adminDash.search}" placeholder="${t(placeholderKey)}" /></label>`;
}

function matchContributionCourseId(name) {
  const q = String(name || "").trim().toLowerCase();
  if (!q) return null;
  for (const c of catalog().placements || []) {
    if (c.code?.toLowerCase() === q || c.name?.toLowerCase() === q) return c.id;
  }
  for (const c of catalog().placements || []) {
    if (c.name?.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q)) return c.id;
  }
  return null;
}

export async function loadAdminTab() {
  if (!adminToken()) {
    navigate("/admin-gate", { replace: true });
    return;
  }
  const tab = adminDash.tab;
  adminDash.loading = true;
  adminDash.error = "";
  try {
    if (tab === "courses") {
      adminDash.rows = [];
    } else if (tab === "extra") {
      adminDash.rows = catalog().extraSections || [];
    } else if (tab === "analytics") {
      const range = ["7", "30", "90", "all"].includes(adminDash.range) ? adminDash.range : "7";
      adminDash.summary = await adminRequest(
        `/api/admin/analytics/summary?range=${encodeURIComponent(range)}&visitors_limit=40&visitors_offset=0`,
      );
    } else {
      const limit = PAGE_SIZE + 1;
      const offset = adminDash.offset;
      const q = adminDash.search.trim();
      let path = `/api/admin/${tab}?limit=${limit}&offset=${offset}`;
      if (tab === "students") path = `/api/admin/users?limit=${limit}&offset=${offset}`;
      if (tab === "services") path = `/api/admin/services?limit=${limit}&offset=${offset}`;
      if (q) path += `&q=${encodeURIComponent(q)}`;
      if (tab === "feedback" || tab === "reports" || tab === "contributions") await loadStudentDirectory();
      const data = await adminRequest(path);
      const keys =
        tab === "students"
          ? ["users"]
          : tab === "services"
            ? ["services"]
            : [tab];
      const rows = asList(data, keys);
      adminDash.hasNext = rows.length > PAGE_SIZE;
      adminDash.rows = rows.slice(0, PAGE_SIZE);
    }
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      clearAdminToken();
      navigate("/admin-gate", { replace: true });
      return;
    }
    adminDash.error = err.message || t("error.network");
  } finally {
    adminDash.loading = false;
  }
}

export function adminGateView() {
  if (adminToken()) {
    void Promise.resolve().then(() => navigate("/admin", { replace: true }));
  }
  return html`<section class="wizard admin-login" aria-labelledby="staff-title">
    <a class="back" data-nav href="/"><span aria-hidden="true" class="back-arrow">←</span> ${t("admin.gate.back")}</a>
    <div class="admin-login-cover" style="--cover: var(--cover-blue)">
      ${etiquette(t("admin.gate.title"), html`<span>${t("admin.gate.badge")}</span>`)}
    </div>
    <p class="wizard-sub">${t("admin.gate.sub")}</p>
    <form class="paper-form" data-form="admin-gate" novalidate>
      <label class="field"><span>${t("admin.gate.email")}</span>
        <input data-draft="admin-gate" name="email" type="email" autocomplete="username" required value="${adminGate.email}" /></label>
      <label class="field"><span>${t("admin.gate.password")}</span>
        <input data-draft="admin-gate" name="password" type="password" autocomplete="current-password" required value="${adminGate.password}" /></label>
      <p class="form-error" role="alert" ${adminGate.error ? "" : "hidden"}>${adminGate.error}</p>
      <div class="actions">
        <button class="btn btn-primary" type="submit" ${adminGate.sending ? "disabled aria-busy=true" : ""}>${t("admin.gate.submit")}</button>
      </div>
    </form>
  </section>`;
}

function statusLine(row) {
  const status = row.status || "";
  return status ? html`<span class="admin-status" data-status="${status}">${status}</span>` : "";
}

function shortUrl(url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname === "/" ? "" : u.pathname;
    const s = host + path;
    return s.length > 40 ? `${s.slice(0, 38)}…` : s;
  } catch {
    return url.length > 40 ? `${url.slice(0, 38)}…` : url;
  }
}

function toolbar(buttons) {
  return html`<div class="admin-toolbar">${buttons}</div>`;
}

function pager() {
  if (adminDash.tab === "courses" || adminDash.tab === "extra" || adminDash.tab === "analytics") return "";
  if (!adminDash.offset && !adminDash.hasNext) return "";
  return html`<div class="admin-pager">
    <button type="button" class="btn btn-small" data-action="admin-page" data-dir="-1" ${adminDash.offset <= 0 ? "disabled" : ""}>${t("admin.pager.prev")}</button>
    <span class="admin-pager-label">${Math.floor(adminDash.offset / PAGE_SIZE) + 1}</span>
    <button type="button" class="btn btn-small" data-action="admin-page" data-dir="1" ${adminDash.hasNext ? "" : "disabled"}>${t("admin.pager.next")}</button>
  </div>`;
}

function courseActions(c) {
  return html`<div class="admin-row-actions">
    <button type="button" class="btn btn-small" data-action="admin-toggle-course" data-course-id="${c.id}" data-placement-id="${c.placementId}">
      ${adminDash.expanded.has(`${c.placementId}`) ? t("admin.action.collapse") : t("admin.action.expand")}
    </button>
    <button type="button" class="btn btn-small" data-action="admin-toggle-optional" data-course-id="${c.id}" data-placement-id="${c.placementId}" data-optional="${c.isOptional ? "1" : "0"}">
      ${c.isOptional ? t("admin.action.required") : t("admin.action.optional")}
    </button>
    <button type="button" class="btn btn-small" data-action="admin-edit-course" data-course-id="${c.id}" data-placement-id="${c.placementId}">${t("admin.action.edit")}</button>
    <button type="button" class="btn btn-small" data-action="admin-add-link" data-course-id="${c.id}">${t("admin.action.addLink")}</button>
    <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-course" data-course-id="${c.id}" data-placement-id="${c.placementId}">${t("action.delete")}</button>
  </div>`;
}

function linkRow(l, courseId) {
  return html`<li class="admin-link-row">
    <div class="admin-link-main">
      <span class="chip">${l.type}</span>
      <span class="admin-link-label">${l.label || "Link"}</span>
      ${(l.tags || []).map((tag) => html`<span class="chip">${tag}</span>`)}
      ${l.note ? html`<span class="admin-muted">(${l.note})</span>` : ""}
      <a class="admin-url" href="${l.url}" target="_blank" rel="noopener noreferrer">${shortUrl(l.url)}</a>
    </div>
    <div class="admin-row-actions">
      <button type="button" class="btn btn-small" data-action="admin-edit-link" data-link-id="${l.id}" data-course-id="${courseId}">${t("admin.action.edit")}</button>
      <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-link" data-link-id="${l.id}">${t("action.delete")}</button>
    </div>
  </li>`;
}

function coursesPanel() {
  const programs = catalog().programs || [];
  const q = adminDash.search.trim().toLowerCase();
  if (!programs.length) return html`<p class="no-links">${t("admin.empty")}</p>`;
  return html`${toolbar(html`
      <button type="button" class="btn btn-primary btn-small" data-action="admin-add-course">${t("admin.action.addCourse")}</button>
      ${searchBar("admin.search")}
    `)}
    <div class="sheet is-split">
      ${programs.map((p) => {
        const years = (p.years || [])
          .map((y) => {
            const sems = (y.semesters || [])
              .map((s) => {
                const courses = (s.courses || []).filter((c) => {
                  if (!q) return true;
                  return (
                    c.code.toLowerCase().includes(q) ||
                    c.name.toLowerCase().includes(q) ||
                    (c.links || []).some((l) => (l.label || "").toLowerCase().includes(q) || (l.url || "").toLowerCase().includes(q))
                  );
                });
                if (!courses.length && q) return null;
                return html`<section class="admin-sem-block" aria-labelledby="adm-s-${s.id}">
                  <h4 class="semester-title" id="adm-s-${s.id}">${s.name} <span class="count">${tn("count.courses", courses.length)}</span></h4>
                  <ol class="courses">
                    ${courses.map((c) => {
                      const open = adminDash.expanded.has(String(c.placementId));
                      return html`<li class="course admin-course ${open ? "is-open" : ""} ${c.isOptional ? "is-optional" : ""}">
                        <div class="course-head">
                          <span class="course-code"><bdi class="code">${c.code}</bdi></span>
                          <span class="course-name">${c.name}${c.isOptional ? html` <span class="chip">${t("admin.optional")}</span>` : ""}</span>
                          <span class="count">${tn("count.links", (c.links || []).length)}</span>
                        </div>
                        ${courseActions(c)}
                        ${open
                          ? html`<ul class="admin-links">${(c.links || []).length ? c.links.map((l) => linkRow(l, c.id)) : html`<li class="no-links">${t("admin.noLinks")}</li>`}</ul>`
                          : ""}
                      </li>`;
                    })}
                  </ol>
                </section>`;
              })
              .filter(Boolean);
            if (!sems.length && q) return null;
            return html`<div class="admin-year-block">
              <h3 class="year-title">${y.name}</h3>
              ${sems}
            </div>`;
          })
          .filter(Boolean);
        if (!years.length && q) return null;
        return html`<section class="semester admin-program" aria-labelledby="adm-p-${p.id}">
          <div class="margin">
            <h2 class="semester-title admin-program-title" id="adm-p-${p.id}">${p.name}
              <span class="count">${tn("count.years", p.years.length)} · ${tn("count.courses", coursesIn(p))}</span></h2>
          </div>
          <div class="semester-body">
            ${years}
          </div>
        </section>`;
      })}
    </div>`;
}

function extraPanel() {
  const q = adminDash.search.trim().toLowerCase();
  const sections = (catalog().extraSections || []).filter((section) => {
    if (!q) return true;
    if ((section.title || "").toLowerCase().includes(q)) return true;
    return (section.links || []).some((l) => (l.label || "").toLowerCase().includes(q) || (l.url || "").toLowerCase().includes(q));
  });
  return html`${toolbar(html`<button type="button" class="btn btn-primary btn-small" data-action="admin-add-section">${t("admin.action.addSection")}</button>${searchBar("admin.search.extra")}`)}
    ${!sections.length
      ? html`<p class="no-links">${t("admin.empty")}</p>`
      : html`<div class="sheet is-split">
          ${sections.map(
            (section, i) => html`<section class="semester" aria-labelledby="adm-ex-${section.id}">
              <div class="margin" aria-hidden="true"><span class="numeral">${i + 1}</span></div>
              <div class="semester-body">
                <h2 class="semester-title" id="adm-ex-${section.id}">${section.icon || "📁"} ${section.title}
                  <span class="count">${tn("count.links", (section.links || []).length)}</span></h2>
                <div class="admin-row-actions">
                  <button type="button" class="btn btn-small" data-action="admin-edit-section" data-section-id="${section.id}">${t("admin.action.edit")}</button>
                  <button type="button" class="btn btn-small" data-action="admin-add-extra-link" data-section-id="${section.id}">${t("admin.action.addLink")}</button>
                  <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-section" data-section-id="${section.id}">${t("action.delete")}</button>
                </div>
                <ul class="admin-links">
                  ${(section.links || []).map(
                    (l) => html`<li class="admin-link-row">
                      <div class="admin-link-main">
                        <span class="chip">${l.type}</span>
                        <span class="admin-link-label">${l.label || "Link"}</span>
                        <a class="admin-url" href="${l.url}" target="_blank" rel="noopener noreferrer">${shortUrl(l.url)}</a>
                      </div>
                      <div class="admin-row-actions">
                        <button type="button" class="btn btn-small" data-action="admin-edit-extra-link" data-link-id="${l.id}" data-section-id="${section.id}">${t("admin.action.edit")}</button>
                        <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-extra-link" data-link-id="${l.id}">${t("action.delete")}</button>
                      </div>
                    </li>`,
                  )}
                </ul>
              </div>
            </section>`,
          )}
        </div>`}`;
}

function queueSheet(rows, renderBody) {
  if (adminDash.loading) return html`<p class="no-links">${t("loading")}</p>`;
  if (adminDash.error) return html`<p class="form-error" role="alert">${adminDash.error}</p>`;
  if (!rows.length) return html`<p class="no-links">${t("admin.empty")}</p>`;
  return html`<div class="sheet is-split">
    ${rows.map(
      (row, i) => html`<section class="semester" aria-labelledby="adm-q-${row.id || i}">
        <div class="margin" aria-hidden="true"><span class="numeral">${adminDash.offset + i + 1}</span></div>
        <div class="semester-body" id="adm-q-${row.id || i}">${renderBody(row)}</div>
      </section>`,
    )}
  </div>${pager()}`;
}

function pick(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v != null && String(v).trim()) return String(v);
  }
  return "";
}

function reportActions(r) {
  if (r.status === "rejected") {
    return html`<div class="admin-row-actions">
      <button type="button" class="btn btn-small" data-action="admin-report-status" data-id="${r.id}" data-status="open">${t("admin.action.reopen")}</button>
      <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-report" data-id="${r.id}">${t("action.delete")}</button>
    </div>`;
  }
  if (r.status === "resolved") {
    return html`<div class="admin-row-actions">
      <button type="button" class="btn btn-small" data-action="admin-report-status" data-id="${r.id}" data-status="open">${t("admin.action.reopen")}</button>
    </div>`;
  }
  return html`<div class="admin-row-actions">
    <button type="button" class="btn btn-small btn-primary" data-action="admin-report-status" data-id="${r.id}" data-status="resolved">${t("admin.action.resolve")}</button>
    <button type="button" class="btn btn-small btn-danger" data-action="admin-report-status" data-id="${r.id}" data-status="rejected">${t("admin.action.reject")}</button>
  </div>`;
}

function contribActions(c) {
  if (c.status === "rejected") {
    return html`<div class="admin-row-actions">
      <button type="button" class="btn btn-small" data-action="admin-contrib-status" data-id="${c.id}" data-status="pending">${t("admin.action.reopen")}</button>
      <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-contrib" data-id="${c.id}">${t("action.delete")}</button>
    </div>`;
  }
  if (c.status === "approved") {
    return html`<div class="admin-row-actions"><span class="chip">${t("admin.status.approved")}</span></div>`;
  }
  return html`<div class="admin-row-actions">
    <button type="button" class="btn btn-small btn-primary" data-action="admin-approve-contrib" data-id="${c.id}">${t("admin.action.approveAdd")}</button>
    <button type="button" class="btn btn-small btn-danger" data-action="admin-contrib-status" data-id="${c.id}" data-status="rejected">${t("admin.action.reject")}</button>
  </div>`;
}

function feedbackActions(item) {
  if (item.status === "rejected") {
    return html`<div class="admin-row-actions">
      <button type="button" class="btn btn-small" data-action="admin-feedback-status" data-id="${item.id}" data-status="new">${t("admin.action.reopen")}</button>
      <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-feedback" data-id="${item.id}">${t("action.delete")}</button>
    </div>`;
  }
  if (item.status === "read") {
    return html`<div class="admin-row-actions">
      <button type="button" class="btn btn-small" data-action="admin-feedback-status" data-id="${item.id}" data-status="new">${t("admin.action.markNew")}</button>
    </div>`;
  }
  return html`<div class="admin-row-actions">
    <button type="button" class="btn btn-small btn-primary" data-action="admin-feedback-status" data-id="${item.id}" data-status="read">${t("admin.action.markRead")}</button>
    <button type="button" class="btn btn-small btn-danger" data-action="admin-feedback-status" data-id="${item.id}" data-status="rejected">${t("admin.action.reject")}</button>
  </div>`;
}

function serviceActions(s) {
  return html`<div class="admin-row-actions">
    <button type="button" class="btn btn-small" data-action="admin-edit-service" data-id="${s.id}">${t("admin.action.edit")}</button>
    ${s.status === "frozen"
      ? html`<button type="button" class="btn btn-small" data-action="admin-unfreeze-service" data-id="${s.id}">${t("admin.action.unfreeze")}</button>`
      : html`<button type="button" class="btn btn-small" data-action="admin-freeze-service" data-id="${s.id}">${t("admin.action.freeze")}</button>`}
    <button type="button" class="btn btn-small" data-action="admin-renew-service" data-id="${s.id}">${t("admin.action.renew")}</button>
    <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-service" data-id="${s.id}">${t("action.delete")}</button>
  </div>`;
}

function analyticsPanel() {
  if (adminDash.loading) return html`<p class="no-links">${t("loading")}</p>`;
  if (adminDash.error) return html`<p class="form-error" role="alert">${adminDash.error}</p>`;
  return analyticsView(adminDash.summary, {
    range: adminDash.range,
    series: adminDash.series,
    linksScope: adminDash.linksScope,
    more: adminDash.more,
    catalog: catalog(),
  });
}

function panelBody() {
  const tab = adminDash.tab;
  if (tab === "courses") return coursesPanel();
  if (tab === "extra") return extraPanel();
  if (tab === "analytics") return analyticsPanel();
  if (tab === "students") {
    return html`${toolbar(searchBar("admin.search.students"))}
      ${queueSheet(adminDash.rows, (u) => html`
      <h2 class="semester-title">${u.handle || `${u.first_name || ""} ${u.last_name || ""}`.trim() || `#${u.id}`}</h2>
      <p class="about-note">${u.number != null ? t("admin.student.number", { n: u.number }) : ""} · ${t("admin.student.visits", { n: u.visit_count || 0 })} · ${t("admin.student.clicks", { n: u.click_count || 0 })}</p>
      <div class="admin-row-actions">
        <button type="button" class="btn btn-small btn-danger" data-action="admin-delete-student" data-id="${u.id}">${t("action.delete")}</button>
      </div>`)}`;
  }
  if (tab === "services") {
    return html`${toolbar(html`<button type="button" class="btn btn-primary btn-small" data-action="admin-add-service">${t("admin.action.addService")}</button>${searchBar("admin.search.services")}`)}
      ${queueSheet(adminDash.rows, (s) => html`
        <h2 class="semester-title">${s.emoji || "🤝"} ${s.title || s.name || `#${s.id}`} ${statusLine(s)}</h2>
        <p>${s.description || s.category || ""}</p>
        <p class="admin-muted">${s.owner_name || ""} ${s.expires_at ? `· ${new Date(s.expires_at).toLocaleDateString()}` : ""}</p>
        ${serviceActions(s)}`)}`;
  }
  if (tab === "reports") {
    return html`${toolbar(searchBar("admin.search.reports"))}
      ${queueSheet(adminDash.rows, (r) => html`
      <h2 class="semester-title">${pick(r, ["course_name", "category"]) || `#${r.id}`} ${statusLine(r)}</h2>
      ${senderLine(r.user_id)}
      <p>${pick(r, ["description", "message", "note"])}</p>
      <p class="admin-muted">${pick(r, ["link_url", "url"])}</p>
      ${reportActions(r)}`)}`;
  }
  if (tab === "contributions") {
    return html`${toolbar(searchBar("admin.search.contributions"))}
      ${queueSheet(adminDash.rows, (c) => html`
      <h2 class="semester-title">${pick(c, ["course_name"]) || `#${c.id}`} ${statusLine(c)}</h2>
      ${senderLine(c.user_id)}
      <p><a class="admin-url" href="${c.link_url}" target="_blank" rel="noopener noreferrer">${shortUrl(c.link_url)}</a></p>
      <p class="admin-muted">${pick(c, ["note", "message"])}</p>
      ${contribActions(c)}`)}`;
  }
  if (tab === "feedback") {
    return html`${toolbar(searchBar("admin.search.feedback"))}
      ${queueSheet(adminDash.rows, (f) => html`
      <h2 class="semester-title">${pick(f, ["category"]) || `#${f.id}`} ${statusLine(f)}
        <span class="count">${f.rating ? `${f.rating}/5` : ""}</span></h2>
      ${senderLine(f.user_id)}
      <p>${pick(f, ["message"]) || t("admin.noMessage")}</p>
      ${feedbackActions(f)}`)}`;
  }
  return html`<p class="no-links">${t("admin.empty")}</p>`;
}

export function adminView() {
  if (!adminToken()) {
    void Promise.resolve().then(() => navigate("/admin-gate", { replace: true }));
    return html`<div class="empty"><p class="empty-title">${t("admin.gate.title")}</p></div>`;
  }
  const current = TABS.find(([id]) => id === adminDash.tab) || TABS[0];
  return html`${coverBand(SECTION_COVERS.admin, t("admin.title"), html`<span>${t(current[1])}</span>`, t("admin.sub"), html`<button type="button" class="btn btn-small" data-action="admin-logout">${t("admin.logout")}</button>`)}
    <div class="filters">
      <nav class="pill-row" aria-label="${t("admin.sections")}">
        ${TABS.map(
          ([id, key, icon]) => html`<button type="button" class="pill" data-action="admin-tab" data-tab="${id}" aria-current="${adminDash.tab === id ? "true" : "false"}">
            <span aria-hidden="true">${icon}</span> ${t(key)}</button>`,
        )}
      </nav>
    </div>
    ${panelBody()}`;
}

/* ── Modals ─────────────────────────────────────────────────────────────── */

function openCourseModal(existing) {
  const tree = programTreeOptions(catalog(), {
    programId: existing?.program?.id,
    yearId: existing?.year?.id,
    semesterId: existing?.semester?.id,
  });
  const editing = !!existing;
  openModal({
    title: editing ? t("admin.form.editCourse") : t("admin.form.addCourse"),
    body: html`<form class="paper-form" data-form="admin-course" data-course-id="${existing?.id || ""}" data-placement-id="${existing?.placementId || ""}">
      <label class="field"><span>${t("admin.form.program")}</span>
        <select name="program_id" data-action="admin-course-cascade">${tree.programOpts}</select></label>
      <label class="field"><span>${t("admin.form.year")}</span>
        <select name="year_id" data-action="admin-course-cascade">${tree.yearOpts}</select></label>
      <label class="field"><span>${t("admin.form.semester")}</span>
        <select name="semester_id">${tree.semOpts}</select></label>
      <label class="field"><span>${t("admin.form.name")}</span>
        <input name="name" type="text" required value="${existing?.name || ""}" /></label>
      <label class="field"><span>${t("admin.form.code")}</span>
        <input name="code" type="text" required value="${existing?.code || ""}" /></label>
      <p class="form-error" role="alert" hidden></p>
      ${modalActions(editing ? t("action.save") : t("admin.action.addCourse"))}
    </form>`,
  });
}

function openLinkModal({ courseId, link } = {}) {
  openModal({
    title: link ? t("admin.form.editLink") : t("admin.form.addLink"),
    body: html`<form class="paper-form" data-form="admin-link" data-course-id="${courseId || ""}" data-link-id="${link?.id || ""}">
      ${linkFormFields({
        type: link?.type || "telegram",
        url: link?.url || "",
        label: link?.label || "",
        note: link?.note || "",
        content: Array.isArray(link?.tags) ? link.tags.join(",") : link?.content_type || "",
      })}
      <p class="form-error" role="alert" hidden></p>
      ${modalActions(link ? t("action.save") : t("admin.action.addLink"))}
    </form>`,
  });
}

function openSectionModal(section) {
  openModal({
    title: section ? t("admin.form.editSection") : t("admin.form.addSection"),
    body: html`<form class="paper-form" data-form="admin-section" data-section-id="${section?.id || ""}">
      <label class="field"><span>${t("admin.form.icon")}</span>
        <input name="icon" type="text" value="${section?.icon || "📁"}" /></label>
      <label class="field"><span>${t("admin.form.title")}</span>
        <input name="title" type="text" required value="${section?.title || ""}" /></label>
      <p class="form-error" role="alert" hidden></p>
      ${modalActions(section ? t("action.save") : t("admin.action.addSection"))}
    </form>`,
  });
}

function openExtraLinkModal({ sectionId, link } = {}) {
  openModal({
    title: link ? t("admin.form.editLink") : t("admin.form.addLink"),
    body: html`<form class="paper-form" data-form="admin-extra-link" data-section-id="${sectionId || ""}" data-link-id="${link?.id || ""}">
      ${linkFormFields({
        type: link?.type || "telegram",
        url: link?.url || "",
        label: link?.label || "",
        note: link?.note || "",
        content: Array.isArray(link?.tags) ? link.tags.join(",") : link?.content_type || "",
      })}
      <p class="form-error" role="alert" hidden></p>
      ${modalActions(link ? t("action.save") : t("admin.action.addLink"))}
    </form>`,
  });
}

function openApproveContribModal(c) {
  const parsed = parseContributionNote(c.note || "");
  const suggested = matchContributionCourseId(c.course_name);
  openModal({
    title: t("admin.form.approveContrib"),
    wide: true,
    body: html`<form class="paper-form" data-form="admin-approve-contrib" data-contrib-id="${c.id}">
      <p class="wizard-sub">${t("admin.form.approveContribSub")}</p>
      <label class="field"><span>${t("admin.form.course")}</span>
        <select name="course_id" required>${coursePlacementOptions(catalog(), suggested)}</select></label>
      ${linkFormFields({
        type: parsed.linkType || c.link_type || "drive",
        url: c.link_url || "",
        label: "Link",
        note: parsed.note,
        content: parsed.contentTypes,
      })}
      <p class="form-error" role="alert" hidden></p>
      ${modalActions(t("admin.action.approveAdd"))}
    </form>`,
  });
}

function openServiceModal(s) {
  const editing = !!s;
  openModal({
    title: editing ? t("admin.form.editService") : t("admin.form.addService"),
    wide: true,
    body: html`<form class="paper-form" data-form="admin-service" data-service-id="${s?.id || ""}">
      <label class="field"><span>${t("admin.form.title")}</span>
        <input name="title" type="text" required value="${s?.title || ""}" /></label>
      <label class="field"><span>${t("admin.form.owner")}</span>
        <input name="owner_name" type="text" value="${s?.owner_name || ""}" /></label>
      <label class="field"><span>${t("admin.form.category")}</span>
        <input name="category" type="text" value="${s?.category || ""}" /></label>
      <label class="field"><span>${t("admin.form.emoji")}</span>
        <input name="emoji" type="text" value="${s?.emoji || "🤝"}" /></label>
      <label class="field"><span>${t("admin.form.description")}</span>
        <textarea name="description" rows="3">${s?.description || ""}</textarea></label>
      <label class="field"><span>${t("admin.form.phone")}</span>
        <input name="phone" type="text" value="${s?.phone || ""}" /></label>
      <label class="field"><span>${t("admin.form.url")}</span>
        <input name="url" type="url" value="${s?.url || ""}" /></label>
      <label class="field"><span>${t("admin.form.status")}</span>
        <select name="status">
          <option value="trial" ${s?.status === "trial" || !s ? "selected" : ""}>Trial</option>
          <option value="active" ${s?.status === "active" ? "selected" : ""}>Active</option>
          <option value="frozen" ${s?.status === "frozen" ? "selected" : ""}>Frozen</option>
        </select></label>
      ${editing
        ? html`<label class="field"><span>${t("admin.form.started")}</span>
            <input name="started_at" type="datetime-local" value="${toLocalInput(s.started_at)}" /></label>
          <label class="field"><span>${t("admin.form.expires")}</span>
            <input name="expires_at" type="datetime-local" value="${toLocalInput(s.expires_at)}" /></label>`
        : ""}
      <div class="field"><span>${t("admin.form.extraLinks")}</span>${serviceLinkRows(s?.links || [{}])}</div>
      <p class="form-error" role="alert" hidden></p>
      ${modalActions(t("action.save"))}
    </form>`,
  });
}

function refreshCourseCascade(select) {
  const form = select.closest("form");
  if (!form) return;
  const programId = Number(form.program_id?.value);
  const prog = (catalog().programs || []).find((p) => Number(p.id) === programId);
  if (form.year_id && select.name === "program_id") {
    form.year_id.innerHTML = (prog?.years || [])
      .map((y) => `<option value="${y.id}">${escapeHtml(y.name)}</option>`)
      .join("");
  }
  const year = prog?.years?.find((y) => Number(y.id) === Number(form.year_id?.value));
  if (form.semester_id) {
    form.semester_id.innerHTML = (year?.semesters || [])
      .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`)
      .join("");
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ── Action + form handlers ─────────────────────────────────────────────── */

export function runAdminAction(el) {
  const action = el.dataset.action;
  const id = Number(el.dataset.id || el.dataset.courseId || el.dataset.linkId || el.dataset.sectionId || el.dataset.serviceId || 0);
  const placementId = Number(el.dataset.placementId || 0);
  const courseId = Number(el.dataset.courseId || 0);
  const sectionId = Number(el.dataset.sectionId || 0);
  const linkId = Number(el.dataset.linkId || 0);

  switch (action) {
    case "admin-confirm-ok": {
      const fn = pendingConfirm;
      pendingConfirm = null;
      closeModal();
      if (fn) void fn();
      return;
    }
    case "admin-analytics-range": {
      const next = el.dataset.range;
      if (!["7", "30", "90", "all"].includes(next) || next === adminDash.range) return;
      adminDash.range = next;
      adminDash.more = new Set();
      loadAdminTab().then(paint);
      return;
    }
    case "admin-analytics-series":
      adminDash.series = el.dataset.series === "roster" ? "roster" : "visitors";
      paint();
      return;
    case "admin-analytics-links":
      adminDash.linksScope = el.dataset.scope === "range" ? "range" : "today";
      paint();
      return;
    case "admin-analytics-more": {
      const key = el.dataset.key;
      if (!key) return;
      if (adminDash.more.has(key)) adminDash.more.delete(key);
      else adminDash.more.add(key);
      paint();
      return;
    }
    case "admin-page": {
      const dir = Number(el.dataset.dir || 0);
      const next = adminDash.offset + dir * PAGE_SIZE;
      if (next < 0) return;
      if (dir > 0 && !adminDash.hasNext) return;
      adminDash.offset = next;
      loadAdminTab().then(paint);
      return;
    }
    case "admin-toggle-course": {
      const key = String(placementId || courseId);
      if (adminDash.expanded.has(key)) adminDash.expanded.delete(key);
      else adminDash.expanded.add(key);
      paint();
      return;
    }
    case "admin-toggle-optional": {
      const current = el.dataset.optional === "1";
      if (!placementId) return toast(t("admin.error.placement"), { error: true });
      void runSafe(async () => {
        await sb(`courses?id=eq.${courseId}`, "PATCH", { is_optional: !current, placement_id: placementId });
      }, current ? t("admin.toast.required") : t("admin.toast.optional"));
      return;
    }
    case "admin-add-course":
      openCourseModal(null);
      return;
    case "admin-edit-course": {
      const c = findCourse(courseId, placementId);
      if (c) openCourseModal(c);
      return;
    }
    case "admin-delete-course":
      confirmAction(t("admin.confirm.course"), () =>
        runSafe(async () => {
          let url = `/api/admin/courses/${courseId}`;
          if (placementId) url += `?placement_id=${placementId}`;
          await adminRequest(url, { method: "DELETE" });
        }, t("admin.toast.courseDeleted")),
      );
      return;
    case "admin-add-link":
      openLinkModal({ courseId });
      return;
    case "admin-edit-link": {
      const found = findLink(linkId);
      if (found) openLinkModal({ courseId: courseId || found.course.id, link: found.link });
      return;
    }
    case "admin-delete-link":
      confirmAction(t("admin.confirm.link"), () =>
        runSafe(async () => {
          await sb(`links?id=eq.${linkId}`, "DELETE");
        }, t("admin.toast.linkDeleted")),
      );
      return;
    case "admin-add-section":
      openSectionModal(null);
      return;
    case "admin-edit-section": {
      const section = (catalog().extraSections || []).find((s) => Number(s.id) === sectionId);
      if (section) openSectionModal(section);
      return;
    }
    case "admin-delete-section":
      confirmAction(t("admin.confirm.section"), () =>
        runSafe(async () => {
          await sb(`extra_sections?id=eq.${sectionId}`, "DELETE");
        }, t("admin.toast.sectionDeleted")),
      );
      return;
    case "admin-add-extra-link":
      openExtraLinkModal({ sectionId });
      return;
    case "admin-edit-extra-link": {
      const section = (catalog().extraSections || []).find((s) => Number(s.id) === sectionId);
      const link = section?.links?.find((l) => Number(l.id) === linkId);
      if (link) openExtraLinkModal({ sectionId, link });
      return;
    }
    case "admin-delete-extra-link":
      confirmAction(t("admin.confirm.link"), () =>
        runSafe(async () => {
          await sb(`extra_links?id=eq.${linkId}`, "DELETE");
        }, t("admin.toast.linkDeleted")),
      );
      return;
    case "admin-report-status":
      void runSafe(async () => {
        await sb(`reports?id=eq.${id}`, "PATCH", { status: el.dataset.status });
      }, t("admin.toast.updated"));
      return;
    case "admin-delete-report":
      confirmAction(t("admin.confirm.report"), () =>
        runSafe(async () => {
          await sb(`reports?id=eq.${id}`, "DELETE");
        }, t("admin.toast.deleted")),
      );
      return;
    case "admin-contrib-status":
      void runSafe(async () => {
        await sb(`contributions?id=eq.${id}`, "PATCH", { status: el.dataset.status });
      }, t("admin.toast.updated"));
      return;
    case "admin-delete-contrib":
      confirmAction(t("admin.confirm.contrib"), () =>
        runSafe(async () => {
          await sb(`contributions?id=eq.${id}`, "DELETE");
        }, t("admin.toast.deleted")),
      );
      return;
    case "admin-approve-contrib": {
      const row = adminDash.rows.find((r) => Number(r.id) === id);
      if (row) openApproveContribModal(row);
      return;
    }
    case "admin-feedback-status":
      void runSafe(async () => {
        await sb(`feedback?id=eq.${id}`, "PATCH", { status: el.dataset.status });
      }, t("admin.toast.updated"));
      return;
    case "admin-delete-feedback":
      confirmAction(t("admin.confirm.feedback"), () =>
        runSafe(async () => {
          await sb(`feedback?id=eq.${id}`, "DELETE");
        }, t("admin.toast.deleted")),
      );
      return;
    case "admin-delete-student":
      confirmAction(t("admin.confirm.student"), () =>
        runSafe(async () => {
          await adminRequest("/api/admin/users", { method: "DELETE", body: { ids: [id] } });
        }, t("admin.toast.deleted")),
      );
      return;
    case "admin-add-service":
      openServiceModal(null);
      return;
    case "admin-edit-service": {
      void (async () => {
        try {
          const list = asList(await adminRequest("/api/admin/services"), ["services"]);
          const s = list.find((x) => Number(x.id) === id);
          if (!s) return toast(t("admin.error.notFound"), { error: true });
          openServiceModal(s);
        } catch (err) {
          toast(err.message || t("error.network"), { error: true });
        }
      })();
      return;
    }
    case "admin-freeze-service":
      void runSafe(async () => {
        await adminRequest(`/api/admin/services/${id}/freeze`, { method: "POST" });
      }, t("admin.toast.frozen"));
      return;
    case "admin-unfreeze-service":
      void runSafe(async () => {
        await adminRequest(`/api/admin/services/${id}/unfreeze`, { method: "POST" });
      }, t("admin.toast.unfrozen"));
      return;
    case "admin-renew-service":
      void runSafe(async () => {
        await adminRequest(`/api/admin/services/${id}/renew`, { method: "POST", body: {} });
      }, t("admin.toast.renewed"));
      return;
    case "admin-delete-service":
      confirmAction(t("admin.confirm.service"), () =>
        runSafe(async () => {
          await adminRequest(`/api/admin/services/${id}`, { method: "DELETE" });
        }, t("admin.toast.deleted")),
      );
      return;
    case "admin-svc-link-add": {
      const list = el.closest("form")?.querySelector("[data-svc-links]");
      if (!list) return;
      const row = document.createElement("div");
      row.className = "admin-svc-link-row";
      row.innerHTML = `<input type="text" name="link_label" placeholder="${escapeHtml(t("admin.form.label"))}" />
        <input type="url" name="link_url" placeholder="https://…" />
        <button type="button" class="btn btn-small" data-action="admin-svc-link-remove" aria-label="${escapeHtml(t("action.remove"))}">✕</button>`;
      list.append(row);
      row.querySelector("input")?.focus();
      return;
    }
    case "admin-svc-link-remove": {
      const row = el.closest(".admin-svc-link-row");
      const list = el.closest("[data-svc-links]");
      if (!row || !list) return;
      if (list.querySelectorAll(".admin-svc-link-row").length <= 1) {
        row.querySelectorAll("input").forEach((input) => {
          input.value = "";
        });
        return;
      }
      row.remove();
      return;
    }
    case "admin-course-cascade":
      refreshCourseCascade(el);
      return;
    default:
      break;
  }
}

export async function submitAdminForm(form) {
  const kind = form.dataset.form;
  const error = form.querySelector(".form-error");
  const fail = (msg) => {
    if (error) {
      error.textContent = msg;
      error.hidden = false;
    } else toast(msg, { error: true });
  };

  if (kind === "admin-course") {
    const name = form.name.value.trim();
    const code = form.code.value.trim();
    const semesterId = Number(form.semester_id.value);
    const courseId = Number(form.dataset.courseId || 0);
    const placementId = Number(form.dataset.placementId || 0);
    if (!name || !code) return fail(t("admin.error.nameCode"));
    await runSafe(async () => {
      if (courseId) {
        const body = { name, code, semester_id: semesterId };
        if (placementId) body.placement_id = placementId;
        await sb(`courses?id=eq.${courseId}`, "PATCH", body);
      } else {
        await sb("courses", "POST", { semester_id: semesterId, name, code, display_order: 0 });
      }
    }, courseId ? t("admin.toast.courseUpdated") : t("admin.toast.courseAdded"));
    return;
  }

  if (kind === "admin-link" || kind === "admin-extra-link") {
    const url = form.url.value.trim();
    if (!url) return fail(t("admin.error.url"));
    if (!isValidUrl(url)) return fail(t("admin.error.urlInvalid"));
    const payload = {
      type: form.type.value,
      url,
      label: form.label.value.trim() || "Link",
      note: form.note.value.trim(),
      content_type: readContentTypes(form),
    };
    const linkId = Number(form.dataset.linkId || 0);
    const courseId = Number(form.dataset.courseId || 0);
    const sectionId = Number(form.dataset.sectionId || 0);
    await runSafe(async () => {
      if (kind === "admin-link") {
        if (linkId) await sb(`links?id=eq.${linkId}`, "PATCH", payload);
        else {
          await sb("links", "POST", {
            ...payload,
            course_id: courseId,
            display_order: nextDisplayOrder(courseId),
          });
        }
      } else if (linkId) await sb(`extra_links?id=eq.${linkId}`, "PATCH", payload);
      else await sb("extra_links", "POST", { ...payload, section_id: sectionId, display_order: 0 });
    }, linkId ? t("admin.toast.linkUpdated") : t("admin.toast.linkAdded"));
    return;
  }

  if (kind === "admin-section") {
    const title = form.title.value.trim();
    const icon = form.icon.value.trim() || "📁";
    if (!title) return fail(t("admin.error.title"));
    const sectionId = Number(form.dataset.sectionId || 0);
    await runSafe(async () => {
      if (sectionId) await sb(`extra_sections?id=eq.${sectionId}`, "PATCH", { title, icon });
      else await sb("extra_sections", "POST", { title, icon, display_order: 0 });
    }, sectionId ? t("admin.toast.sectionUpdated") : t("admin.toast.sectionAdded"));
    return;
  }

  if (kind === "admin-approve-contrib") {
    const courseId = Number(form.course_id.value);
    const url = form.url.value.trim();
    if (!courseId || !url) return fail(t("admin.error.courseUrl"));
    if (!isValidUrl(url)) return fail(t("admin.error.urlInvalid"));
    const contribId = Number(form.dataset.contribId || 0);
    await runSafe(async () => {
      await sb("links", "POST", {
        course_id: courseId,
        type: form.type.value,
        url,
        label: form.label.value.trim() || "Link",
        note: form.note.value.trim(),
        content_type: readContentTypes(form),
        display_order: nextDisplayOrder(courseId),
      });
      await sb(`contributions?id=eq.${contribId}`, "PATCH", { status: "approved" });
    }, t("admin.toast.contribApproved"));
    return;
  }

  if (kind === "admin-service") {
    const title = form.title.value.trim();
    if (!title) return fail(t("admin.error.title"));
    const status = form.status.value || "trial";
    const payload = {
      title,
      owner_name: form.owner_name.value.trim(),
      category: form.category.value.trim(),
      emoji: form.emoji.value.trim(),
      description: form.description.value.trim(),
      phone: form.phone.value.trim(),
      url: form.url.value.trim(),
      status,
      trial: status === "trial",
      links: readServiceLinks(form),
    };
    const serviceId = Number(form.dataset.serviceId || 0);
    if (serviceId) {
      payload.started_at = form.started_at?.value || undefined;
      payload.expires_at = form.expires_at?.value || undefined;
    }
    await runSafe(async () => {
      if (serviceId) await adminRequest(`/api/admin/services/${serviceId}`, { method: "PATCH", body: payload });
      else await adminRequest("/api/admin/services", { method: "POST", body: payload });
    }, serviceId ? t("admin.toast.serviceUpdated") : t("admin.toast.serviceAdded"));
  }
}
