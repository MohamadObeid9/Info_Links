import { html } from "../core/html.js";
import { t, tn } from "../core/i18n.js";
import { state, isRegistered } from "../core/state.js";
import { matches, highlight } from "../core/search.js";
import { href } from "../core/router.js";
import { linkLine, serviceCard, courseEntry, backLink, coverBand, SECTION_COVERS, TAG_ICON } from "./parts.js";
import { linkHref, safeUrl, PLATFORM } from "../ui/links.js";

const mobileBack = () => (state.mobile ? backLink("/", t("wizard.programs")) : "");

const guestNote = () =>
  isRegistered()
    ? ""
    : html`<p class="guest-note">${t("guest.note")} <button type="button" class="link-btn" data-action="sign-in">${t("guest.cta")}</button></p>`;

const head = (titleKey, subKey, extra = "") =>
  html`${mobileBack()}${coverBand(SECTION_COVERS[titleKey.slice(4)] || "--cover-graphite", t(titleKey), "", subKey ? t(subKey) : "", extra)}`;

const nothing = (query, emptyKey) =>
  query
    ? html`<div class="empty"><p class="empty-title">${t("search.none", { query })}</p><p>${t("search.noneHint")}</p></div>`
    : html`<div class="empty"><p class="empty-title">${t(emptyKey)}</p></div>`;

export function extraView() {
  const q = state.query;
  const sections = state.catalog.extraSections
    .map((s) => ({ ...s, shown: matches(q, s.title) ? s.links : s.links.filter((l) => matches(q, l.label, l.note)) }))
    .filter((s) => s.shown.length);
  return html`${head("tab.extra", "extra.sub")}
    ${guestNote()}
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
      : nothing(q, "extra.none")}`;
}

export function communityView() {
  const q = state.query;
  const list = state.services.filter((s) => matches(q, s.title, s.owner_name, s.category, s.description));
  return html`${head("tab.community", "community.sub", html`<a class="btn" data-nav href="/tips#promote">${t("community.promote")}</a>`)}
    ${guestNote()}
    ${list.length ? html`<div class="card-grid">${list.map((s) => serviceCard(s, { context: "community", query: q, level: 2 }))}</div>` : nothing(q, "community.none")}`;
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
        ? nothing(q || companyFilter, "companies.none")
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
        ? nothing(q, "favorites.emptyTitle")
        : html`<div class="empty"><p class="empty-title">${t("favorites.emptyTitle")}</p><p>${t("favorites.empty")}</p></div>`}`;
}

const TELEGRAM_GUIDE = "https://t.me/Info_Links_Contributing_Guide";
const LINK_PLATFORMS = ["telegram", "drive", "classroom", "other"];
const LINK_TAGS = ["td", "cours", "videos", "exams", "other"];

function linkTypesLegend() {
  return html`<p class="type-legend-label">${t("tips.types.where")}</p>
    <ul class="type-legend">
      ${LINK_PLATFORMS.map(
        (type) => html`<li>
          <span class="platform" data-platform="${type}" aria-hidden="true">${PLATFORM[type].abbr}</span>
          <span>${t(`platform.${type}`)}</span>
        </li>`,
      )}
    </ul>
    <p class="type-legend-label">${t("tips.types.inside")}</p>
    <ul class="type-legend">
      ${LINK_TAGS.map(
        (tag) => html`<li><span class="tag" data-tag="${tag}"><span aria-hidden="true">${TAG_ICON[tag]}</span> ${t(`tag.${tag}`)}</span></li>`,
      )}
    </ul>
    <p class="type-legend-elective"><span class="elective">${t("course.elective")}</span> ${t("tips.types.elective")}</p>`;
}

function tipHaystack(id) {
  const fields = [t(`tips.${id}.title`), t(`tips.${id}.body`), t(`tips.${id}.more`, {})];
  if (id === "types") {
    fields.push(
      t("tips.types.where"),
      t("tips.types.inside"),
      t("tips.types.elective"),
      t("course.elective"),
      ...LINK_PLATFORMS.flatMap((type) => [PLATFORM[type].abbr, t(`platform.${type}`)]),
      ...LINK_TAGS.map((tag) => t(`tag.${tag}`)),
    );
  }
  return fields;
}

export function tipsView({ canInstall }) {
  const q = state.query;
  const tip = (id, icon, titleKey, body) => html`<section class="semester is-tip" id="${id}" aria-labelledby="tip-${id}">
    <div class="margin" aria-hidden="true"><span class="numeral is-icon">${icon}</span></div>
    <div class="semester-body"><h2 class="semester-title" id="tip-${id}">${t(titleKey)}</h2>${body}</div>
  </section>`;
  const tips = [
    ["find", "🔎", ""],
    ["types", "🏷️", linkTypesLegend()],
    ["star", "⭐", ""],
    ["copy", "⎘", ""],
    ["links", "🔗", ""],
    ["add", "➕", html`<p class="actions"><a class="btn btn-primary" data-nav href="/report-submit?mode=add">${t("tips.add.cta")}</a>
      <a class="btn" href="${TELEGRAM_GUIDE}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">${t("tips.add.guide")} ↗</a></p>`],
    ["report", "🛠️", html`<p class="actions"><a class="btn btn-primary" data-nav href="/report-submit">${t("tips.report.cta")}</a></p>`],
    ["feedback", "💬", html`<p class="actions"><a class="btn btn-primary" data-nav href="/feedback">${t("tips.feedback.cta")}</a></p>`],
    ["promote", "🤝", html`<p class="actions"><a class="btn" href="${TELEGRAM_GUIDE}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">${t("tips.promote.cta")} ↗</a></p>`],
    ["install", "📲", canInstall ? html`<p class="actions"><button type="button" class="btn btn-primary" data-action="install">${t("tips.install.cta")}</button></p>` : html`<p>${t("tips.install.done")}</p>`],
  ].filter(([id]) => matches(q, ...tipHaystack(id)));
  return html`${head("tab.tips", "tips.sub")}
    ${guestNote()}
    ${tips.length
      ? html`<div class="sheet is-split">${tips.map(([id, icon, extra]) => tip(id, icon, `tips.${id}.title`, html`<p>${highlight(t(`tips.${id}.body`), q)}</p>${t(`tips.${id}.more`) !== `tips.${id}.more` ? html`<p>${highlight(t(`tips.${id}.more`), q)}</p>` : ""}${extra}`))}</div>`
      : nothing(q, "tips.none")}`;
}
