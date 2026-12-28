import { html } from "../core/html.js";
import { t, tn } from "../core/i18n.js";
import { state, isRegistered } from "../core/state.js";
import { matches, highlight } from "../core/search.js";
import { href } from "../core/router.js";
import { linkLine, serviceCard, courseEntry, backLink, coverBand, SECTION_COVERS } from "./parts.js";
import { linkHref, safeUrl } from "../ui/links.js";

const mobileBack = () => (state.mobile ? backLink("/", t("wizard.programs")) : "");

const head = (titleKey, subKey, extra = "") =>
  html`${mobileBack()}${coverBand(SECTION_COVERS[titleKey.slice(4)] || "--cover-graphite", t(titleKey), "", subKey ? t(subKey) : "", extra)}`;

const nothing = (query) => html`<div class="empty"><p class="empty-title">${t("search.none", { query })}</p></div>`;

export function extraView() {
  const q = state.query;
  const sections = state.catalog.extraSections
    .map((s) => ({ ...s, shown: matches(q, s.title) ? s.links : s.links.filter((l) => matches(q, l.label, l.note)) }))
    .filter((s) => s.shown.length);
  return html`${head("tab.extra", "extra.sub")}
    ${sections.length
      ? html`<div class="sheet is-split">${sections.map(
          (s) => html`<section class="semester is-extra" aria-labelledby="ex-${s.id}">
            <div class="margin" aria-hidden="true"><span class="numeral is-icon">${s.icon}</span></div>
            <div class="semester-body">
              <h2 class="semester-title" id="ex-${s.id}">${highlight(s.title, q)} <span class="count">${tn("count.links", s.shown.length)}</span></h2>
              <ul class="links is-roomy">${s.shown.map((l) => linkLine(l, { query: q }))}</ul>
            </div>
          </section>`,
        )}</div>`
      : nothing(q)}`;
}

export function communityView() {
  const q = state.query;
  const list = state.services.filter((s) => matches(q, s.title, s.owner_name, s.category, s.description));
  return html`${head("tab.community", "community.sub", html`<a class="btn" data-nav href="/tips#promote">${t("community.promote")}</a>`)}
    ${list.length ? html`<div class="card-grid">${list.map((s) => serviceCard(s, { context: "community", query: q, level: 2 }))}</div>` : nothing(q)}`;
}

export function sidebar() {
  if (state.mobile || !state.services.length || state.tab === "community" || state.view !== "home") return "";
  return html`<section class="side-card" aria-labelledby="side-title">
    <h2 id="side-title" class="side-title">${t("tab.community")}</h2>
    <p class="side-sub">${t("community.side")}</p>
    <div class="side-list">${state.services.slice(0, 4).map((s) => serviceCard(s, { compact: true, context: "sidebar" }))}</div>
    <a class="side-more" data-nav href="${href({ tab: "community" })}">${t("community.all", { count: state.services.length })}</a>
  </section>`;
}

let companyFilter = "";

export function setCompanyFilter(value) {
  companyFilter = companyFilter === value ? "" : value;
}

export function companiesView() {
  const q = state.query;
  const all = state.companies;
  const specs = [...new Set(all.map((c) => c.specialisation).filter(Boolean))].sort();
  const list = all.filter((c) => (!companyFilter || c.specialisation === companyFilter) && matches(q, c.name, c.specialisation, c.location, c.description));
  return html`${head("tab.companies", "companies.sub", html`<button type="button" class="btn btn-primary" data-action="suggest-company">${t("companies.suggest")}</button>`)}
    ${specs.length
      ? html`<div class="filters"><div class="pill-row" role="group" aria-label="${t("companies.filter")}">
          ${specs.map((s) => html`<button type="button" class="pill" data-action="company-filter" data-value="${s}" aria-pressed="${s === companyFilter}">${s}</button>`)}
        </div></div>`
      : ""}
    ${list.length
      ? html`<div class="card-grid">${list.map(
          (c) => html`<article class="company">
            <h2 class="company-name">${highlight(c.name, q)}</h2>
            <p class="company-meta"><span class="chip">${highlight(c.specialisation, q)}</span> <span class="place">${highlight(c.location, q)}</span></p>
            <p class="company-desc">${highlight(c.description, q)}</p>
            ${c.student_count ? html`<p class="company-proof">${tn("companies.interned", c.student_count)}</p>` : ""}
            ${c.submitted_by ? html`<p class="company-by">${t("companies.by", { name: c.submitted_by })}</p>` : ""}
            ${safeUrl(c.url)
              ? html`<a class="btn btn-small" href="${linkHref(c.url)}" target="_blank" rel="noopener noreferrer" data-action="open-company" data-id="${c.id}">${t("companies.visit")} ↗</a>`
              : ""}
          </article>`,
        )}</div>`
      : all.length
        ? nothing(q || companyFilter)
        : html`<div class="empty"><p class="empty-title">${t("companies.none")}</p></div>`}`;
}

export function favoritesView() {
  if (!isRegistered()) {
    return html`${head("tab.favorites", "")}
      <div class="empty is-invite">
        <p class="empty-title">${t("favorites.guestTitle")}</p>
        <p>${t("favorites.guest")}</p>
        <p><button type="button" class="btn btn-primary" data-action="sign-in" data-reason="star">${t("guest.cta")}</button></p>
      </div>`;
  }
  const q = state.query;
  const courses = [...state.favorites]
    .map((id) => state.catalog.courseById.get(id))
    .filter(Boolean)
    .filter((c) => matches(q, c.code, c.name))
    .sort((a, b) => a.code.localeCompare(b.code));
  return html`${head("tab.favorites", "favorites.sub")}
    ${courses.length
      ? html`<ol class="courses is-standalone">${courses.map((c) => courseEntry(c, { query: q, path: true }))}</ol>`
      : state.favorites.size
        ? nothing(q)
        : html`<div class="empty"><p class="empty-title">${t("favorites.emptyTitle")}</p><p>${t("favorites.empty")}</p></div>`}`;
}

const TELEGRAM_GUIDE = "https://t.me/Info_Links_Contributing_Guide";

export function tipsView({ canInstall }) {
  const tip = (id, icon, titleKey, body) => html`<section class="semester is-tip" id="${id}" aria-labelledby="tip-${id}">
    <div class="margin" aria-hidden="true"><span class="numeral is-icon">${icon}</span></div>
    <div class="semester-body"><h2 class="semester-title" id="tip-${id}">${t(titleKey)}</h2>${body}</div>
  </section>`;
  const tips = [
    ["star", "⭐", ""],
    ["links", "🔗", ""],
    ["add", "➕", html`<p class="actions"><a class="btn btn-primary" data-nav href="/report-submit?mode=add">${t("tips.add.cta")}</a>
      <a class="btn" href="${TELEGRAM_GUIDE}" target="_blank" rel="noopener noreferrer">${t("tips.add.guide")} ↗</a></p>`],
    ["report", "🛠️", html`<p class="actions"><a class="btn btn-primary" data-nav href="/report-submit">${t("tips.report.cta")}</a></p>`],
    ["feedback", "💬", html`<p class="actions"><a class="btn btn-primary" data-nav href="/feedback">${t("tips.feedback.cta")}</a></p>`],
    ["promote", "🤝", html`<p class="actions"><a class="btn" href="${TELEGRAM_GUIDE}" target="_blank" rel="noopener noreferrer">${t("tips.promote.cta")} ↗</a></p>`],
    ["install", "📲", canInstall ? html`<p class="actions"><button type="button" class="btn btn-primary" data-action="install">${t("tips.install.cta")}</button></p>` : ""],
  ].filter(([id]) => matches(state.query, t(`tips.${id}.title`), t(`tips.${id}.body`)));
  return html`${head("tab.tips", "tips.sub")}
    ${tips.length
      ? html`<div class="sheet is-split">${tips.map(([id, icon, extra]) => tip(id, icon, `tips.${id}.title`, html`<p>${highlight(t(`tips.${id}.body`), state.query)}</p>${extra}`))}</div>`
      : nothing(state.query)}`;
}
