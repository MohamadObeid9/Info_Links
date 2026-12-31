import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { GITHUB, TELEGRAM } from "../ui/shell.js";
import { backLink, coverBand, SECTION_COVERS } from "./parts.js";

const GUIDE = "https://t.me/Info_Links_Contributing_Guide";

const SECTIONS = [
  ["why", "1"],
  ["start", "2"],
  ["now", "3"],
  ["free", "4"],
  ["help", "5"],
];

const helpActions = () => html`<p class="actions">
  <a class="btn btn-primary" href="${GITHUB}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">${t("about.help.github")} ↗</a>
  <a class="btn" href="${TELEGRAM}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">${t("about.help.telegram")} ↗</a>
  <a class="btn" href="${GUIDE}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">${t("about.help.guide")} ↗</a>
  <a class="btn" data-nav href="/report-submit?mode=add">${t("tips.add.cta")}</a>
</p>`;

export function aboutView() {
  const back = state.mobile ? backLink("/", t("wizard.programs")) : "";
  return html`${back}${coverBand(SECTION_COVERS.about, t("about.title"), "", t("about.sub"))}
    <div class="sheet is-split">
      ${SECTIONS.map(
        ([id, n]) => html`<section class="semester is-tip" aria-labelledby="about-${id}">
          <div class="margin" aria-hidden="true"><span class="numeral">${n}</span></div>
          <div class="semester-body">
            <h2 class="semester-title" id="about-${id}">${t(`about.${id}.title`)}</h2>
            <p>${t(`about.${id}.body`)}</p>
            ${id === "why" ? html`<p class="about-note">${t("about.why.note")}</p>` : ""}
            ${id === "start" ? html`<p class="about-note">${t("about.start.note")}</p>` : ""}
            ${id === "now" ? html`<p class="about-note">${t("about.now.note")}</p>` : ""}
            ${id === "help" ? helpActions() : ""}
          </div>
        </section>`,
      )}
    </div>`;
}
