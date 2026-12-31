import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { openModal, closeModal } from "./modal.js";
import { requireStudent } from "./auth.js";
import { toast } from "./toast.js";
import { safeUrl } from "./links.js";
import { send } from "../views/forms.js";
import { parseItems } from "../views/checklists.js";

function wire(dialog, validate, payload, path) {
  const form = dialog.querySelector("form");
  const error = dialog.querySelector(".form-error");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const problem = validate(values);
    if (problem) {
      error.textContent = t(problem);
      error.hidden = false;
      return;
    }
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    try {
      await send(path, payload(values));
      closeModal();
      toast(t("suggest.sent"));
    } catch (err) {
      error.textContent = err.status === 429 ? t("auth.error.slow") : t("error.network");
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}

export function suggestCompany() {
  requireStudent("suggest", () => {
    const dialog = openModal({
      title: t("companies.suggest"),
      body: html`<form class="paper-form is-modal" novalidate>
        <p class="lede">${t("companies.suggestLede")}</p>
        <label class="field"><span>${t("companies.f.name")}</span><input name="name" required maxlength="80" /></label>
        <label class="field"><span>${t("companies.f.url")}</span><input name="url" type="url" dir="ltr" placeholder="https://" required maxlength="300" /></label>
        <div class="field-row">
          <label class="field"><span>${t("companies.f.spec")}</span><input name="specialisation" placeholder="${t("companies.f.specPh")}" maxlength="40" /></label>
          <label class="field"><span>${t("companies.f.location")}</span><input name="location" placeholder="${t("companies.f.locationPh")}" maxlength="60" /></label>
        </div>
        <label class="field"><span>${t("companies.f.desc")}</span><textarea name="description" rows="3" maxlength="400"></textarea></label>
        <p class="form-error" role="alert" hidden></p>
        <div class="actions"><button class="btn btn-primary" type="submit">${t("suggest.send")}</button><button class="btn btn-quiet" type="button" data-close>${t("action.cancel")}</button></div>
      </form>`,
    });
    wire(
      dialog,
      (v) => (!v.name.trim() ? "companies.error.name" : !safeUrl(v.url) ? "form.error.url" : ""),
      (v) => ({ name: v.name.trim(), url: safeUrl(v.url), specialisation: v.specialisation.trim(), location: v.location.trim(), description: v.description.trim() }),
      "/api/companies",
    );
  });
}

export function suggestChecklist() {
  requireStudent("suggest", () => {
    const dialog = openModal({
      title: t("checklists.suggest"),
      body: html`<form class="paper-form is-modal" novalidate>
        <p class="lede">${t("checklists.suggestLede")}</p>
        <label class="field"><span>${t("checklists.f.title")}</span><input name="title" required maxlength="120" placeholder="${t("checklists.f.titlePh")}" /></label>
        <label class="field"><span>${t("checklists.f.desc")}</span><input name="description" maxlength="1000" /></label>
        <label class="field"><span>${t("checklists.f.items")}</span><textarea name="items" rows="6" required></textarea>
          <small>${t("checklists.f.itemsHint")}</small></label>
        <p class="form-error" role="alert" hidden></p>
        <div class="actions"><button class="btn btn-primary" type="submit">${t("suggest.send")}</button><button class="btn btn-quiet" type="button" data-close>${t("action.cancel")}</button></div>
      </form>`,
    });
    wire(
      dialog,
      (v) => (!v.title.trim() ? "checklists.error.title" : !parseItems(v.items).length ? "checklists.error.items" : ""),
      (v) => ({ title: v.title.trim(), description: v.description.trim(), items: parseItems(v.items) }),
      "/api/checklists",
    );
  });
}
