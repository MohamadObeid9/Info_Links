import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { isRegistered } from "../core/state.js";
import { authenticate, validateIdentity } from "../core/session.js";
import { openModal, closeModal } from "./modal.js";
import { toast } from "./toast.js";

export function requireStudent(reason, then) {
  if (isRegistered()) {
    then?.();
    return true;
  }
  openAuth({ reason, then });
  return false;
}

function form(mode, reason) {
  const register = mode === "register";
  return html`<form class="auth-form" data-mode="${mode}" novalidate>
    ${reason ? html`<p class="lede">${t(`auth.reason.${reason}`)}</p>` : ""}
    <div class="field-row">
      <label class="field"><span>${t("auth.first")}</span><input name="first_name" autocomplete="given-name" required maxlength="40" /></label>
      <label class="field"><span>${t("auth.last")}</span><input name="last_name" autocomplete="family-name" required maxlength="40" /></label>
    </div>
    <label class="field">
      <span>${t(register ? "auth.numberNew" : "auth.number")}</span>
      <input name="number" type="number" inputmode="numeric" min="1" max="100" required />
      <small>${t(register ? "auth.numberHintNew" : "auth.numberHint")}</small>
    </label>
    <p class="form-error" role="alert" hidden></p>
    <div class="actions">
      <button class="btn btn-primary" type="submit">${t(register ? "auth.create" : "auth.signIn")}</button>
      <button class="btn btn-quiet" type="button" data-switch="${register ? "login" : "register"}">
        ${t(register ? "auth.haveAccount" : "auth.new")}
      </button>
    </div>
  </form>`;
}

export function openAuth({ reason = "", then, mode = "register" } = {}) {
  const dialog = openModal({ title: t(mode === "register" ? "auth.titleNew" : "auth.titleBack"), body: form(mode, reason) });
  const formEl = dialog.querySelector("form");
  const error = dialog.querySelector(".form-error");
  const showError = (key) => {
    error.textContent = t(key);
    error.hidden = false;
  };

  dialog.querySelector("[data-switch]").addEventListener("click", (e) => openAuth({ reason, then, mode: e.currentTarget.dataset.switch }));

  formEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(formEl));
    const problem = validateIdentity(input);
    if (problem) return showError(`auth.error.${problem}`);
    const button = formEl.querySelector("[type=submit]");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const user = await authenticate(mode, input);
      closeModal();
      toast(t("auth.welcome", { handle: user.handle }));
      then?.();
    } catch (err) {
      if (err.status === 409) showError("auth.error.taken");
      else if (err.status === 404 || err.status === 401) showError("auth.error.unknown");
      else if (err.status === 429) showError("auth.error.slow");
      else showError("error.network");
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  });
}
