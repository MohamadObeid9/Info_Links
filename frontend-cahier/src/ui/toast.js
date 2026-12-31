import { html } from "../core/html.js";

export function toast(message, { error = false, ms = 3600 } = {}) {
  const box = document.getElementById("toasts");
  if (!box) return;
  const el = document.createElement("div");
  el.className = `toast${error ? " is-error" : ""}`;
  el.innerHTML = String(html`${message}`);
  box.append(el);
  setTimeout(() => {
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 300);
  }, ms);
}
