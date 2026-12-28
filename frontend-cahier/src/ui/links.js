import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { isRegistered } from "../core/state.js";
import { trackLinkClick, trackServiceClick } from "../core/analytics.js";
import { openModal, closeModal } from "./modal.js";
import { requireStudent } from "./auth.js";

export function safeUrl(url) {
  try {
    const u = new URL(String(url || "").trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

export const linkHref = (url) => (isRegistered() ? safeUrl(url) || "#" : "#");

export const PLATFORM = {
  telegram: { abbr: "TG", name: "Telegram" },
  drive: { abbr: "GD", name: "Google Drive" },
  classroom: { abbr: "GC", name: "Google Classroom" },
  other: { abbr: "OT", name: "" },
};

const HOSTS = [
  [/(^|\.)(t\.me|telegram\.me|telegram\.org)$/, "Telegram"],
  [/^classroom\.google\.com$/, "Google Classroom"],
  [/^(drive|docs)\.google\.com$/, "Google Drive"],
];

export function platformOf(url) {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  return HOSTS.find(([re]) => re.test(host))?.[1] || host;
}

export function openLink(link, programId) {
  requireStudent("link", () => confirmLink(link, programId));
}

/** Same leaving prompt as openLink, open to guests. */
export function openPublicLink(url) {
  confirmLink({ url, kind: "public" });
}

function confirmLink(link, programId) {
  const url = safeUrl(link.url);
  if (!url) {
    openModal({ title: t("leave.badTitle"), body: html`<p>${t("leave.bad")}</p><div class="actions"><button class="btn btn-primary" data-close>${t("action.ok")}</button></div>` });
    return;
  }
  const platform = platformOf(url);
  const dialog = openModal({
    title: t("leave.title"),
    body: html`<p class="lede">${t("leave.to", { platform })}</p>
      <p class="url-box"><bdi dir="ltr">${url}</bdi></p>
      ${link.note ? html`<p class="leave-note"><strong>${t("leave.note")}</strong> ${link.note}</p>` : ""}
      <div class="actions">
        <a class="btn btn-primary" href="${url}" target="_blank" rel="noopener noreferrer" data-go>${t("leave.open")} ↗</a>
        <button class="btn btn-quiet" type="button" data-close>${t("action.cancel")}</button>
      </div>`,
  });
  dialog.querySelector("[data-go]").addEventListener("click", () => {
    if (link.kind === "service") trackServiceClick(link.id, link.context || "list");
    else trackLinkClick(link, programId);
    closeModal();
  });
}

export const canOpenDirectly = () => isRegistered();
