import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { highlight } from "../core/search.js";
import { href } from "../core/router.js";
import { linkHref, safeUrl, PLATFORM } from "../ui/links.js";

export const TAG_ICON = { td: "✏️", cours: "📄", videos: "🎬", sessions: "🎤", exams: "📝", other: "📦" };

export function tags(list) {
  if (!list?.length) return "";
  return html`<span class="tags">${list.map((tag) => html`<span class="tag" data-tag="${tag}"><span aria-hidden="true">${TAG_ICON[tag]}</span> ${t(`tag.${tag}`)}</span>`)}</span>`;
}

export function linkLine(link, { programId = "", query = "" } = {}) {
  const p = PLATFORM[link.type] || PLATFORM.other;
  const label = link.label || t("link.untitled");
  return html`<li class="link">
    <a class="link-open" href="${linkHref(link.url)}" target="_blank" rel="noopener noreferrer"
      data-action="open-link" data-kind="${link.kind}" data-id="${link.id}" data-program="${programId}">
      <span class="platform" data-platform="${link.type}" aria-hidden="true">${p.abbr}</span>
      <span class="link-label">${highlight(label, query)}</span>
      ${p.name ? html`<span class="sr-only">${p.name}</span>` : ""}
    </a>
    ${link.note ? html`<span class="link-note">${highlight(link.note, query)}</span>` : ""}
    ${tags(link.tags)}
  </li>`;
}

export function courseEntry(course, { query = "", path = false } = {}) {
  const fav = state.favorites.has(course.id);
  const programId = course.program?.id ?? "";
  return html`<li class="course" id="course-${course.placementId}">
    <div class="course-head">
      <bdi class="code" dir="ltr">${highlight(course.code, query)}</bdi>
      <span class="course-name">${highlight(course.name, query)}</span>
      ${course.isOptional ? html`<span class="elective">${t("course.elective")}</span>` : ""}
      <button type="button" class="star" data-action="star" data-course="${course.id}" aria-pressed="${fav}"
        aria-label="${t(fav ? "star.remove" : "star.add", { code: course.code })}" title="${t(fav ? "star.remove" : "star.add", { code: course.code })}">
        <span aria-hidden="true">${fav ? "★" : "☆"}</span>
      </button>
    </div>
    ${path ? html`<p class="course-path">${coursePath(course)}</p>` : ""}
    ${course.links.length
      ? html`<ul class="links">${course.links.map((l) => linkLine(l, { programId, query }))}</ul>`
      : html`<p class="no-links">${t("course.noLinks")}
          <a data-nav href="/report-submit?mode=add&course=${course.id}">${t("course.addLink")}</a></p>`}
  </li>`;
}

export function coursePath(course) {
  const p = course.program;
  return html`<a data-nav href="${href({ tab: p.slug })}">${p.name}</a><span aria-hidden="true"> / </span><a data-nav href="${href({ tab: p.slug, yearId: course.year.id })}">${course.year.name}</a><span aria-hidden="true"> / </span><a data-nav href="${href({ tab: p.slug, yearId: course.year.id, semesterId: course.semester.id })}">${course.semester.name}</a>`;
}

export function serviceCard(s, { compact = false, context = "list", query = "", level = 3 } = {}) {
  const links = [
    ...(safeUrl(s.url) ? [{ label: t("service.site"), url: s.url }] : []),
    ...(s.links || []).filter((l) => safeUrl(l.url)),
  ];
  const phone = String(s.phone || "").replace(/[^\d+]/g, "");
  return html`<article class="service${compact ? " is-compact" : ""}">
    <div class="service-head">
      <span class="service-mark" aria-hidden="true">${s.emoji || "🤝"}</span>
      <div>
        ${level === 2
          ? html`<h2 class="service-title">${highlight(s.title, query)}</h2>`
          : level === 3
            ? html`<h3 class="service-title">${highlight(s.title, query)}</h3>`
            : html`<p class="service-title">${highlight(s.title, query)}</p>`}
        <p class="service-owner">${s.owner_name}${s.category ? html` <span class="chip">${s.category}</span>` : ""}</p>
      </div>
    </div>
    ${compact ? "" : html`<p class="service-desc">${highlight(s.description, query)}</p>`}
    <div class="service-actions">
      ${links.slice(0, compact ? 1 : 3).map(
        (l, i) => html`<a class="btn btn-small" href="${linkHref(l.url)}" target="_blank" rel="noopener noreferrer"
          data-action="open-service" data-id="${s.id}" data-index="${i}" data-context="${context}">${l.label || t("service.open")}</a>`,
      )}
      ${!compact && phone ? html`<a class="btn btn-small btn-quiet" href="tel:${phone}">${t("service.call")}</a>` : ""}
    </div>
  </article>`;
}

export function serviceLinks(s) {
  return [...(safeUrl(s.url) ? [{ label: t("service.site"), url: s.url }] : []), ...(s.links || []).filter((l) => safeUrl(l.url))];
}

const PROGRAM_COVERS = ["--cover-blue", "--cover-red", "--cover-green", "--cover-violet"];
export const SECTION_COVERS = {
  extra: "--cover-yellow",
  community: "--cover-orange",
  companies: "--cover-graphite",
  checklists: "--cover-violet",
  tips: "--cover-teal",
  favorites: "--cover-pink",
  report: "--cover-graphite",
  feedback: "--cover-teal",
  about: "--cover-blue",
  admin: "--cover-graphite",
};

export function programCover(program) {
  const i = (state.catalog?.programs || []).findIndex((p) => p.id === program.id);
  return PROGRAM_COVERS[(i < 0 ? 0 : i) % PROGRAM_COVERS.length];
}

export const coursesIn = (program) => program.years.reduce((n, y) => n + y.semesters.reduce((m, s) => m + s.courses.length, 0), 0);

export const etiquette = (name, meta, { heading = false } = {}) => {
  const metaEl = meta ? html`<span class="etiquette-meta">${meta}</span>` : "";
  return heading
    ? html`<div class="etiquette"><h1 class="etiquette-name">${name}</h1>${metaEl}</div>`
    : html`<span class="etiquette"><span class="etiquette-name">${name}</span>${metaEl}</span>`;
};

export function coverBand(cover, title, meta = "", sub = "", extra = "") {
  return html`<header class="cover-band" style="--cover: var(${cover})">
    <div class="cover-inner">${etiquette(title, meta, { heading: true })}${extra ? html`<div class="cover-extra">${extra}</div>` : ""}</div>
    ${sub ? html`<p class="cover-sub">${sub}</p>` : ""}
  </header>`;
}

export const backLink = (to, label) => html`<a class="back" data-nav href="${to}"><span aria-hidden="true" class="back-arrow">←</span> ${label}</a>`;
