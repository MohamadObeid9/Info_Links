import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { isRegistered, state } from "../core/state.js";
import { authenticate, bootstrap, validateIdentity, hasAccountOnDevice } from "../core/session.js";
import { openModal, closeModal } from "./modal.js";
import { toast } from "./toast.js";
import { copyText } from "./links.js";

export function requireStudent(reason, then) {
  if (!state.sessionReady) {
    bootstrap().then(() => {
      if (isRegistered()) then?.();
      else openAuth({ reason, then });
    });
    return false;
  }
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

function duplicateForm(input) {
  const name = `${input.first_name} ${input.last_name}`.trim();
  return html`<div class="auth-form">
    <p class="lede">${t("auth.dup.body", { name })}</p>
    <div class="actions">
      <button class="btn btn-primary" type="button" data-dup="signin">${t("auth.dup.yes")}</button>
      <button class="btn" type="button" data-dup="different">${t("auth.dup.no")}</button>
    </div>
    <p class="form-error" role="alert" hidden></p>
  </div>`;
}

export function openAuth({ reason = "", then, mode } = {}) {
  const start = mode || (hasAccountOnDevice() ? "login" : "register");
  const dialog = openModal({ title: t(start === "register" ? "auth.titleNew" : "auth.titleBack"), body: form(start, reason) });
  bindAuth(dialog, { reason, then, mode: start });
}

function bindAuth(dialog, { reason, then, mode, preset } = {}) {
  const formEl = dialog.querySelector("form");
  const error = dialog.querySelector(".form-error");
  const showError = (key) => {
    error.textContent = t(key);
    error.hidden = false;
  };
  if (preset && formEl) {
    if (formEl.first_name) formEl.first_name.value = preset.first_name || "";
    if (formEl.last_name) formEl.last_name.value = preset.last_name || "";
    if (formEl.number && preset.number) formEl.number.value = preset.number;
  }

  dialog.querySelector("[data-switch]")?.addEventListener("click", (e) => openAuth({ reason, then, mode: e.currentTarget.dataset.switch }));

  dialog.querySelector("[data-dup='signin']")?.addEventListener("click", () => {
    openAuth({ reason, then, mode: "login" });
    const next = document.querySelector("dialog form");
    if (next && preset) {
      next.first_name.value = preset.first_name || "";
      next.last_name.value = preset.last_name || "";
      next.number.focus();
    }
  });

  dialog.querySelector("[data-dup='different']")?.addEventListener("click", async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      const user = await authenticate("register", preset, { confirmDifferent: true });
      showSavedLogin(preset, user, then);
    } catch (err) {
      error.hidden = false;
      error.textContent = err.status === 409 ? t("auth.error.taken") : t("error.network");
      button.disabled = false;
    }
  });

  formEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(formEl));
    const problem = validateIdentity(input);
    if (problem) return showError(`auth.error.${problem}`);
    const button = formEl.querySelector("[type=submit]");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const user = await authenticate(mode, input);
      if (mode === "register") showSavedLogin(input, user, then);
      else {
        closeModal();
        toast(t("auth.welcome", { handle: user?.handle || "" }));
        then?.();
      }
    } catch (err) {
      if (err.status === 409 && err.code === "name_exists") {
        openModal({ title: t("auth.dup.title"), body: duplicateForm(input) });
        bindAuth(document.querySelector("#modal-root dialog"), { reason, then, mode: "register", preset: input });
        return;
      }
      if (err.status === 409) showError("auth.error.taken");
      else if (err.status === 404 || err.status === 401) showError("auth.error.unknown");
      else if (err.status === 429) showError("auth.error.slow");
      else if (err.status === 400) {
        error.textContent = err.message || t("auth.error.number");
        error.hidden = false;
      } else showError("error.network");
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }
  });
}

function showSavedLogin(creds, user, then) {
  const first = String(creds.first_name || user?.first_name || "").trim();
  const last = String(creds.last_name || user?.last_name || "").trim();
  const number = String(creds.number || user?.number || "");
  const text = `${first} · ${last} · ${number}`;
  const dialog = openModal({
    title: t("auth.savedTitle"),
    body: html`<p class="lede">${t("auth.savedBody")}</p>
      <p class="saved-login"><bdi>${text}</bdi></p>
      <div class="actions">
        <button type="button" class="btn btn-primary" data-copy-login>${t("auth.savedCopy")}</button>
        <button type="button" class="btn" data-close>${t("auth.savedDone")}</button>
      </div>`,
    onClose: () => {
      toast(t("auth.welcome", { handle: user?.handle || "" }));
      then?.();
    },
  });
  dialog.querySelector("[data-copy-login]")?.addEventListener("click", async (e) => {
    const button = e.currentTarget;
    try {
      await copyText(`${first} ${last} ${number}`);
      button.textContent = t("auth.savedCopied");
    } catch {
      toast(t("link.copyFailed"), { error: true });
    }
  });
}
