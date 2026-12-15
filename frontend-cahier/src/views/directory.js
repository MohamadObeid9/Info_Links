import { html } from "../core/html.js";
import { t, tn } from "../core/i18n.js";
import { state, isRegistered } from "../core/state.js";
import { matches, score } from "../core/search.js";
import { href } from "../core/router.js";
import { courseEntry, linkLine, serviceCard, backLink, coverBand, etiquette, programCover, coursesIn, SECTION_COVERS } from "./parts.js";

const heading = (level, cls, id, content) =>
  level === 2
    ? html`<h2 class="${cls}" id="${id}">${content}</h2>`
    : level === 3
      ? html`<h3 class="${cls}" id="${id}">${content}</h3>`
      : html`<h4 class="${cls}" id="${id}">${content}</h4>`;

const sortForQuery = (courses, query) =>
  query ? [...courses].sort((a, b) => score(query, a.code, a.name) - score(query, b.code, b.name)) : courses;

function visibleTree(programs, { yearId, semesterId, query }) {
  return programs
    .map((program) => ({
      program,
      years: program.years
        .filter((y) => !yearId || y.id === yearId)
        .map((year) => ({
          year,
          semesters: year.semesters
            .filter((s) => !semesterId || s.id === semesterId)
            .map((semester) => ({ semester, courses: sortForQuery(semester.courses.filter((c) => matches(query, c.code, c.name)), query) }))
            .filter((s) => s.courses.length || !query),
        }))
        .filter((y) => y.semesters.length),
    }))
    .filter((p) => p.years.length);
}

function filters(program) {
  const { yearId, semesterId } = state;
  const year = program.years.find((y) => y.id === yearId);
  const pill = (label, to, current) => html`<a class="pill" data-nav href="${href(to)}" aria-current="${current ? "true" : "false"}">${label}</a>`;
  return html`<div class="filters">
    <nav class="pill-row" aria-label="${t("filter.years")}">
      ${pill(t("filter.allYears"), { tab: program.slug }, !yearId)}
      ${program.years.map((y) => pill(y.name, { tab: program.slug, yearId: y.id }, y.id === yearId))}
    </nav>
    ${year
      ? html`<nav class="pill-row" aria-label="${t("filter.semesters")}">
          ${pill(t("filter.allSemesters"), { tab: program.slug, yearId }, !semesterId)}
          ${year.semesters.map((s) => pill(s.name, { tab: program.slug, yearId, semesterId: s.id }, s.id === semesterId))}
        </nav>`
      : ""}
  </div>`;
}

function semesterBlock({ semester, courses }, query, level = 4) {
  return html`<section class="semester" aria-labelledby="sem-${semester.id}">
    <div class="margin" aria-hidden="true"><span class="numeral">${semester.numeral}</span></div>
    <div class="semester-body">
      ${heading(level, "semester-title", `sem-${semester.id}`, html`${semester.name} <span class="count">${tn("count.courses", courses.length)}</span>`)}
      ${courses.length ? html`<ol class="courses">${courses.map((c) => courseEntry(c, { query }))}</ol>` : html`<p class="no-links">${t("semester.empty")}</p>`}
    </div>
  </section>`;
}

function withServices(blocks) {
  const services = state.services;
  if (!services.length) return blocks;
  const out = [];
  blocks.forEach((b, i) => {
    out.push(b);
    if ((i + 1) % 3 === 0) {
      const s = services[Math.floor(i / 3) % services.length];
      out.push(html`<aside class="inline-service" aria-label="${t("tab.community")}">
        <p class="inline-service-label">${t("community.inline")}</p>${serviceCard(s, { context: "inline", level: 0 })}</aside>`);
    }
  });
  return out;
}

function tree(programs, query) {
  const visible = visibleTree(programs, { yearId: state.yearId, semesterId: state.semesterId, query });
  if (!visible.length) return null;
  const single = programs.length === 1;
  let blocks = [];
  for (const { program, years } of visible) {
    const yearBlocks = years.map(
      ({ year, semesters }) => html`<section class="year" aria-labelledby="year-${year.id}">
        ${heading(single ? 2 : 3, "year-title", `year-${year.id}`, year.name)}
        ${semesters.map((s) => semesterBlock(s, query, single ? 3 : 4))}
      </section>`,
    );
    blocks.push(
      single
        ? yearBlocks
        : html`<section class="program" aria-labelledby="prog-${program.id}">
            <h2 class="program-title" id="prog-${program.id}"><a data-nav href="${href({ tab: program.slug })}">${program.name}</a></h2>
            ${yearBlocks}
          </section>`,
    );
  }
  if (single) blocks = blocks.flat();
  return html`<div class="sheet">${withServices(blocks)}</div>`;
}

function extraMatches(query) {
  if (!query) return "";
  const hits = [];
  for (const section of state.catalog.extraSections) {
    for (const l of section.links) if (matches(query, l.label, l.note, section.title)) hits.push(l);
  }
  if (!hits.length) return "";
  return html`<section class="also" aria-labelledby="also-extra">
    <h2 class="also-title" id="also-extra">${t("search.alsoExtra")}</h2>
    <ul class="links">${hits.map((l) => linkLine(l, { query }))}</ul>
  </section>`;
}

const guestNote = () =>
  isRegistered()
    ? ""
    : html`<p class="guest-note">${t("guest.note")} <button type="button" class="link-btn" data-action="sign-in">${t("guest.cta")}</button></p>`;

function noResults(query) {
  return html`<div class="empty">
    <p class="empty-title">${t("search.none", { query })}</p>
    <p>${t("search.noneHint")}</p>
    <p><a class="btn" data-nav href="/report-submit?mode=add">${t("search.addMissing")}</a></p>
  </div>`;
}

const SECTIONS = [
  ["extra", "📦"],
  ["community", "🤝"],
  ["companies", "🏢"],
  ["checklists", "✅"],
  ["favorites", "⭐"],
  ["tips", "💡"],
];

function shelf({ titleTag = "h1" } = {}) {
  const title = t("home.title");
  return html`<section class="shelf" aria-labelledby="shelf-title">
    ${titleTag === "h1" ? html`<h1 class="shelf-title" id="shelf-title">${title}</h1>` : html`<h2 class="shelf-title" id="shelf-title">${title}</h2>`}
    <p class="shelf-sub">${t("home.sub", { courses: state.catalog.counts.courses, links: state.catalog.counts.links })}</p>
    <ul class="notebooks">
      ${state.catalog.programs.map(
        (p) => html`<li><a class="notebook" style="--cover: var(${programCover(p)})" data-nav href="${href({ tab: p.slug })}">
          ${etiquette(p.name, html`<span>${tn("count.years", p.years.length)}</span><span>${tn("count.courses", coursesIn(p))}</span>`)}
        </a></li>`,
      )}
    </ul>
    <ul class="slims">
      ${SECTIONS.filter(([tab]) => state.available[tab] !== false).map(
        ([tab, icon]) => html`<li><a class="slim" style="--cover: var(${SECTION_COVERS[tab]})" data-nav href="${href({ tab })}">
          <span class="slim-icon" aria-hidden="true">${icon}</span><span class="slim-name">${t(`tab.${tab}`)}</span></a></li>`,
      )}
    </ul>
  </section>`;
}

const programMeta = (p) => html`<span>${tn("count.years", p.years.length)}</span><span>${tn("count.courses", coursesIn(p))}</span>`;

function pickProgram() {
  return html`<section class="wizard">${shelf()}</section>`;
}

function pickSemester(program) {
  const years = program.years.filter((y) => !state.yearId || y.id === state.yearId);
  return html`<section class="wizard">
    ${backLink("/", t("wizard.programs"))}
    ${coverBand(programCover(program), program.name, programMeta(program))}
    ${years.map(
      (y) => html`<section class="pick-year" aria-labelledby="py-${y.id}">
        <h2 id="py-${y.id}">${y.name}</h2>
        <ul class="pick-semesters">
          ${y.semesters.map(
            (s) => html`<li><a class="sem-pick" data-nav href="${href({ tab: program.slug, yearId: y.id, semesterId: s.id })}">
              <span class="numeral" aria-hidden="true">${s.numeral}</span>
              <span class="sem-pick-name">${s.name}</span>
              <span class="pick-meta">${tn("count.courses", s.courses.length)}</span></a></li>`,
          )}
        </ul>
      </section>`,
    )}
  </section>`;
}

function semesterList(program) {
  const year = program.years.find((y) => y.semesters.some((s) => s.id === state.semesterId));
  const semester = year?.semesters.find((s) => s.id === state.semesterId);
  if (!semester) return pickSemester(program);
  const service = state.services[0];
  return html`<section class="wizard">
    ${backLink(href({ tab: program.slug }), program.name)}
    <div class="semester is-solo">
      <div class="margin" aria-hidden="true"><span class="numeral">${semester.numeral}</span></div>
      <div class="semester-body">
        <h1 class="wizard-title">${semester.name}</h1>
        <p class="wizard-sub">${year.name}</p>
        ${guestNote()}
        <ol class="courses">${semester.courses.map((c) => courseEntry(c))}</ol>
        ${service ? html`<aside class="inline-service" aria-label="${t("tab.community")}"><p class="inline-service-label">${t("community.inline")}</p>${serviceCard(service, { context: "inline", level: 0 })}</aside>` : ""}
      </div>
    </div>
  </section>`;
}

export function directoryView() {
  const { catalog, tab, query, mobile } = state;
  const program = catalog.programBySlug.get(tab) || null;

  if (mobile && !query) {
    if (!program) return pickProgram();
    return state.semesterId ? semesterList(program) : pickSemester(program);
  }

  const body = tree(program ? [program] : catalog.programs, query);
  const intro =
    !program && !query
      ? html`${shelf()}<h2 class="everything">${t("home.everything")}</h2>`
      : program
        ? coverBand(programCover(program), program.name, programMeta(program))
        : html`<h1 class="sr-only">${t("search.results", { query })}</h1>`;

  return html`${intro}
    ${program && !query ? filters(program) : ""}
    ${guestNote()}
    ${body || noResults(query)}
    ${!program ? extraMatches(query) : ""}`;
}
