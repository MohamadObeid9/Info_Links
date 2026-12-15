import { html, mount } from "../core/html.js";
import { t } from "../core/i18n.js";
import { focusRef, restoreFocus } from "./focus.js";

let current = null;

export function openModal({ title, body, wide = false, onClose } = {}) {
  closeModal();
  const opener = document.activeElement;
  const openerRef = focusRef(opener);
  const root = document.getElementById("modal-root");
  mount(
    root,
    html`<dialog class="sheet-modal${wide ? " is-wide" : ""}" aria-labelledby="modal-title">
      <div class="modal-head">
        <h2 id="modal-title">${title}</h2>
        <button type="button" class="icon-btn" data-close aria-label="${t("action.close")}">✕</button>
      </div>
      <div class="modal-body">${body}</div>
    </dialog>`,
  );
  const dialog = root.querySelector("dialog");
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog || e.target.closest("[data-close]")) closeModal();
  });
  dialog.addEventListener("close", () => {
    if (current?.dialog !== dialog) return;
    current = null;
    dialog.remove();
    onClose?.();
    if (opener && document.contains(opener)) opener.focus();
    else if (openerRef) requestAnimationFrame(() => restoreFocus(openerRef));
  });
  current = { dialog };
  dialog.showModal();
  (dialog.querySelector("[autofocus], input, select, textarea") || dialog.querySelector(".btn-primary"))?.focus();
  return dialog;
}

export function closeModal() {
  if (current?.dialog?.open) current.dialog.close();
}
