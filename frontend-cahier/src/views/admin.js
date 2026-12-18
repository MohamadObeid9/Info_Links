import { html } from "../core/html.js";
import { t, tn } from "../core/i18n.js";
import { navigate } from "../core/router.js";
import { etiquette, coverBand, SECTION_COVERS, programCover, coursesIn } from "./parts.js";
import { ApiError } from "../core/api.js";

const ADMIN_TOKEN_KEY = "infolinks_token";

export const adminGate = { email: "", password: "", error: "", sending: false };
export const adminDash = { tab: "courses", error: "", loading: false, rows: [], summary: null };

export function adminToken() {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (!token) return "";
  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    if (payload.exp * 1000 > Date.now()) return token;
  } catch {
    /* ignore */
  }
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  return "";
}

export function clearAdminToken() {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
}

async function adminRequest(path, { method = "GET", body } = {}) {
  const headers = { Accept: "application/json" };
  const token = adminToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "offline");
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(res.status, data?.error || data?.message || `HTTP ${res.status}`);
  return data;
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
    } else if (tab === "analytics") {
      adminDash.summary = await adminRequest("/api/admin/analytics/summary?range=7d");
    } else if (tab === "students") {
      const data = await adminRequest("/api/admin/users?limit=11&offset=0");
      adminDash.rows = Array.isArray(data) ? data : data?.users || data?.items || [];
    } else if (tab === "services") {
      const data = await adminRequest("/api/admin/services?limit=11&offset=0");
      adminDash.rows = Array.isArray(data) ? data : data?.services || data?.items || [];
    } else if (tab === "extra") {
      adminDash.rows = (await adminRequest("/api/admin/extra_sections")) || [];
    } else {
      const data = await adminRequest(`/api/admin/${tab}?limit=11&offset=0`);
      adminDash.rows = Array.isArray(data) ? data : data?.[tab] || data?.items || [];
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
    <div class="admin-login-cover" style="--cover: var(--cover-graphite)">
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

function coursesPanel(catalog) {
  const programs = catalog?.programs || [];
  if (!programs.length) return html`<p class="no-links">${t("admin.empty")}</p>`;
  return html`<div class="sheet">
    ${programs.map(
      (p) => html`<section class="semester" aria-labelledby="adm-p-${p.id}">
        <div class="margin" aria-hidden="true"><span class="numeral is-icon" style="color: var(${programCover(p)})">■</span></div>
        <div class="semester-body">
          <h2 class="semester-title" id="adm-p-${p.id}">${p.name}
            <span class="count">${tn("count.years", p.years.length)} · ${tn("count.courses", coursesIn(p))}</span></h2>
          ${p.years.map(
            (y) => html`<div class="admin-year-block">
              <h3 class="year-title">${y.name}</h3>
              ${y.semesters.map(
                (s) => html`<section class="admin-sem-block" aria-labelledby="adm-s-${s.id}">
                  <h4 class="semester-title" id="adm-s-${s.id}">${s.name} <span class="count">${tn("count.courses", s.courses.length)}</span></h4>
                  <ol class="courses">
                    ${s.courses.map(
                      (c) => html`<li class="course">
                        <div class="course-head">
                          <span class="course-code"><bdi class="code">${c.code}</bdi></span>
                          <span class="course-name">${c.name}</span>
                          <span class="count">${tn("count.links", (c.links || []).length)}</span>
                        </div>
                      </li>`,
                    )}
                  </ol>
                </section>`,
              )}
            </div>`,
          )}
        </div>
      </section>`,
    )}
  </div>`;
}

function queueSheet(rows, renderBody) {
  if (adminDash.loading) return html`<p class="no-links">${t("loading")}</p>`;
  if (adminDash.error) return html`<p class="form-error" role="alert">${adminDash.error}</p>`;
  if (!rows.length) return html`<p class="no-links">${t("admin.empty")}</p>`;
  return html`<div class="sheet">
    ${rows.map(
      (row, i) => html`<section class="semester" aria-labelledby="adm-q-${row.id || i}">
        <div class="margin" aria-hidden="true"><span class="numeral">${i + 1}</span></div>
        <div class="semester-body" id="adm-q-${row.id || i}">${renderBody(row)}</div>
      </section>`,
    )}
  </div>`;
}

function pick(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v != null && String(v).trim()) return String(v);
  }
  return "";
}

function analyticsPanel() {
  if (adminDash.loading) return html`<p class="no-links">${t("loading")}</p>`;
  if (adminDash.error) return html`<p class="form-error" role="alert">${adminDash.error}</p>`;
  const s = adminDash.summary || {};
  const stats = [
    ["visitors", pick(s, ["unique_visitors", "visitors", "users_7d"]) || "—"],
    ["views", pick(s, ["page_views", "views", "pageViews"]) || "—"],
    ["clicks", pick(s, ["link_clicks", "clicks", "linkClicks"]) || "—"],
  ];
  return html`<div class="sheet">
    <section class="semester">
      <div class="margin" aria-hidden="true"><span class="numeral is-icon">📈</span></div>
      <div class="semester-body">
        <h2 class="semester-title">${t("admin.analytics.title")} <span class="count">${t("admin.analytics.range")}</span></h2>
        <ul class="admin-stats">
          ${stats.map(
            ([key, value]) => html`<li>
              <span class="admin-stat-value">${value}</span>
              <span class="admin-stat-label">${t(`admin.analytics.${key}`)}</span>
            </li>`,
          )}
        </ul>
      </div>
    </section>
  </div>`;
}

function panelBody(catalog) {
  const tab = adminDash.tab;
  if (tab === "courses") return coursesPanel(catalog);
  if (tab === "analytics") return analyticsPanel();
  if (tab === "extra") {
    return queueSheet(adminDash.rows, (section) => html`
      <h2 class="semester-title">${section.title || section.name || `#${section.id}`}
        <span class="count">${tn("count.links", (section.links || []).length)}</span></h2>`);
  }
  if (tab === "students") {
    return queueSheet(adminDash.rows, (u) => html`
      <h2 class="semester-title">${u.handle || `${u.first_name || ""} ${u.last_name || ""}`.trim() || `#${u.id}`}</h2>
      <p class="about-note">${u.number != null ? t("admin.student.number", { n: u.number }) : ""}</p>`);
  }
  if (tab === "services") {
    return queueSheet(adminDash.rows, (s) => html`
      <h2 class="semester-title">${s.name || `#${s.id}`} ${statusLine(s)}</h2>
      <p>${s.description || s.category || ""}</p>`);
  }
  return queueSheet(adminDash.rows, (row) => html`
    <h2 class="semester-title">${pick(row, ["course_name", "category", "name"]) || `#${row.id}`} ${statusLine(row)}</h2>
    <p>${pick(row, ["description", "message", "note", "link_url"])}</p>`);
}

export function adminView(catalog) {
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
    ${panelBody(catalog)}`;
}
