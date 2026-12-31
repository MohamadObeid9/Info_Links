import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { request } from "../core/api.js";
import { safeUrl } from "../ui/links.js";
import { TAG_ICON, coverBand, SECTION_COVERS } from "./parts.js";

const CONTENT = ["td", "cours", "videos", "exams", "other"];
const PLATFORMS = ["telegram", "drive", "classroom", "other"];
export const FEEDBACK_CATEGORIES = ["ui/ux", "content", "functionality", "performance", "accessibility", "other"];

export const report = {
  mode: "report",
  programId: "",
  yearId: "",
  semesterId: "",
  courseId: "",
  linkId: "",
  description: "",
  url: "",
  platform: "telegram",
  content: [],
  note: "",
  sending: false,
};

export const feedback = { category: "", rating: 0, hover: 0, message: "", sending: false };

export function send(path, body) {
  return request(path, { method: "POST", body });
}

export function encodeContributionNote({ platform, content, note }) {
  const parts = [];
  if (platform) parts.push(`[Type:${platform}]`);
  if (content.length) parts.push(`[Content:${content.join(",")}]`);
  if (note.trim()) parts.push(note.trim());
  return parts.join(" ");
}

export function prefillReport(params) {
  const mode = params.get("mode") === "add" ? "add" : "report";
  report.mode = mode;
  const id = Number(params.get("course"));
  const course = id && state.catalog?.courseById.get(id);
  if (course) {
    Object.assign(report, {
      programId: String(course.program.id),
      yearId: String(course.year.id),
      semesterId: String(course.semester.id),
      courseId: String(course.id),
    });
  }
}

export function selectedCourse() {
  return state.catalog?.courseById.get(Number(report.courseId)) || null;
}

function picker() {
  const programs = state.catalog.programs;
  const program = programs.find((p) => String(p.id) === report.programId);
  const year = program?.years.find((y) => String(y.id) === report.yearId);
  const semester = year?.semesters.find((s) => String(s.id) === report.semesterId);
  const select = (name, label, options, value, disabled) => html`<label class="field">
    <span>${label}</span>
    <select data-draft="report" name="${name}" ${disabled ? "disabled" : ""} required>
      <option value="">${t("form.choose")}</option>
      ${options.map((o) => html`<option value="${o.id}" ${String(o.id) === value ? "selected" : ""}>${o.label}</option>`)}
    </select>
  </label>`;
  return html`<fieldset class="picker">
    <legend>${t("form.whichCourse")}</legend>
    <div class="picker-grid">
      ${select("programId", t("form.program"), programs.map((p) => ({ id: p.id, label: p.name })), report.programId, false)}
      ${select("yearId", t("form.year"), (program?.years || []).map((y) => ({ id: y.id, label: y.name })), report.yearId, !program)}
      ${select("semesterId", t("form.semester"), (year?.semesters || []).map((s) => ({ id: s.id, label: s.name })), report.semesterId, !year)}
      ${select("courseId", t("form.course"), (semester?.courses || []).map((c) => ({ id: c.id, label: `${c.code} ${c.name}` })), report.courseId, !semester)}
    </div>
  </fieldset>`;
}

export function reportView() {
  const add = report.mode === "add";
  const course = selectedCourse();
  const tabsEl = html`<nav class="segmented" aria-label="${t("report.title")}">
    <a data-nav href="/report-submit" aria-current="${add ? "false" : "page"}">${t("report.tabReport")}</a>
    <a data-nav href="/report-submit?mode=add" aria-current="${add ? "page" : "false"}">${t("report.tabAdd")}</a>
  </nav>`;
  return html`${coverBand(SECTION_COVERS.report, t("report.title"), "", t(add ? "report.subAdd" : "report.subReport"))}
    ${tabsEl}
    <form class="paper-form" data-form="report" novalidate>
      ${picker()}
      ${add
        ? html`<label class="field"><span>${t("add.url")}</span>
            <input data-draft="report" name="url" type="url" inputmode="url" dir="ltr" placeholder="https://t.me/…" value="${report.url}" required /></label>
          <fieldset class="field"><legend>${t("add.platform")}</legend>
            <div class="choice-row">${PLATFORMS.map(
              (p) => html`<label class="choice"><input type="radio" data-draft="report" name="platform" value="${p}" ${report.platform === p ? "checked" : ""} /> ${t(`platform.${p}`)}</label>`,
            )}</div></fieldset>
          <fieldset class="field"><legend>${t("add.content")}</legend>
            <div class="choice-row">${CONTENT.map(
              (c) => html`<label class="choice"><input type="checkbox" data-draft="report" name="content" value="${c}" ${report.content.includes(c) ? "checked" : ""} /> <span aria-hidden="true">${TAG_ICON[c]}</span> ${t(`tag.${c}`)}</label>`,
            )}</div></fieldset>
          <label class="field"><span>${t("add.note")}</span>
            <input data-draft="report" name="note" maxlength="120" placeholder="${t("add.notePlaceholder")}" value="${report.note}" />
            <small>${t("add.noteHint")}</small></label>`
        : course && !course.links.length
          ? html`<p class="form-hint">${t("report.noLinks")} <a data-nav href="/report-submit?mode=add&course=${course.id}">${t("course.addLink")}</a></p>`
          : html`<label class="field"><span>${t("report.which")}</span>
            <select data-draft="report" name="linkId" ${course ? "" : "disabled"} required>
              <option value="">${t("report.chooseLink")}</option>
              ${(course?.links || []).map((l) => html`<option value="${l.id}" ${String(l.id) === report.linkId ? "selected" : ""}>${l.label || t("link.untitled")}${l.note ? ` (${l.note})` : ""}</option>`)}
            </select></label>
          <label class="field"><span>${t("report.what")}</span>
            <textarea data-draft="report" name="description" rows="4" maxlength="1000" placeholder="${t("report.whatPlaceholder")}" required>${report.description}</textarea></label>`}
      <p class="form-error" role="alert" hidden></p>
      <div class="actions"><button class="btn btn-primary" type="submit" ${report.sending ? "disabled aria-busy=true" : ""}>${t(add ? "add.send" : "report.send")}</button></div>
    </form>`;
}

export function reportProblem() {
  const course = selectedCourse();
  if (!course) return "form.error.course";
  if (report.mode === "add") return safeUrl(report.url) ? "" : "form.error.url";
  if (!course.links.length) return "report.noLinks";
  if (!course.links.some((l) => String(l.id) === report.linkId)) return "form.error.link";
  return report.description.trim() ? "" : "form.error.description";
}

export function reportPayload() {
  const c = selectedCourse();
  const courseName = c.code ? `${c.name} (${c.code})` : c.name;
  if (report.mode === "add") {
    return ["/api/contributions", { course_name: courseName, link_url: safeUrl(report.url), link_type: report.platform, note: encodeContributionNote(report) }];
  }
  const link = c.links.find((l) => String(l.id) === report.linkId);
  return ["/api/reports", { course_name: courseName, link_url: link?.url || "", description: report.description.trim() }];
}

export function feedbackProblem() {
  if (!feedback.category || !feedback.rating) return "feedback.error";
  if (feedback.category === "other" && !feedback.message.trim()) return "feedback.error.other";
  return "";
}

export function resetReport() {
  Object.assign(report, {
    programId: "",
    yearId: "",
    semesterId: "",
    courseId: "",
    linkId: "",
    description: "",
    url: "",
    platform: "telegram",
    content: [],
    note: "",
    sending: false,
  });
}

export function feedbackView() {
  const f = feedback;
  const shown = f.hover || f.rating;
  return html`${coverBand(SECTION_COVERS.feedback, t("feedback.title"), "", t("feedback.sub"))}
    <form class="paper-form steps" data-form="feedback" novalidate>
      <fieldset class="step is-open">
        <legend><span class="step-n" aria-hidden="true">1</span> ${t("feedback.step1")}</legend>
        <div class="choice-row">${FEEDBACK_CATEGORIES.map(
          (c) => html`<label class="choice is-big"><input type="radio" data-draft="feedback" name="category" value="${c}" ${f.category === c ? "checked" : ""} /> ${t(`feedback.cat.${c}`)}</label>`,
        )}</div>
      </fieldset>
      <fieldset class="step${f.category ? " is-open" : ""}" ${f.category ? "" : "disabled"}>
        <legend><span class="step-n" aria-hidden="true">2</span> ${t("feedback.step2")}</legend>
        <div class="stars" data-stars>
          ${[1, 2, 3, 4, 5].map(
            (n) => html`<label class="star-choice${n <= shown ? " is-lit" : ""}" data-star="${n}">
              <input type="radio" data-draft="feedback" name="rating" value="${n}" ${f.rating === n ? "checked" : ""} />
              <span aria-hidden="true">★</span><span class="sr-only">${t("feedback.stars", { n })}</span></label>`,
          )}
          <span class="stars-label" aria-live="polite">${shown ? t(`feedback.rating.${shown}`) : ""}</span>
        </div>
      </fieldset>
      <fieldset class="step${f.rating ? " is-open" : ""}" ${f.rating ? "" : "disabled"}>
        <legend><span class="step-n" aria-hidden="true">3</span> ${t("feedback.step3")}</legend>
        <label class="field"><span>${f.category === "other" ? t("feedback.otherWhat") : t("feedback.step3")}</span>
          <textarea data-draft="feedback" name="message" rows="4" maxlength="2000" placeholder="${t(f.category === "other" ? "feedback.otherPlaceholder" : "feedback.placeholder")}" ${f.category === "other" ? "required" : ""}>${f.message}</textarea></label>
        <p class="form-error" role="alert" hidden></p>
        <div class="actions"><button class="btn btn-primary" type="submit" ${f.sending ? "disabled aria-busy=true" : ""}>${t("feedback.send")}</button></div>
      </fieldset>
    </form>`;
}
