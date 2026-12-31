import { html } from "../core/html.js";
import { t } from "../core/i18n.js";
import { isStandaloneApp } from "../core/analytics.js";
import { openModal } from "./modal.js";

export function isIosDevice() {
  const ua = navigator.userAgent || "";
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

export function isIosSafari() {
  if (!isIosDevice()) return false;
  const ua = navigator.userAgent || "";
  if (/crios|fxios|edgios/i.test(ua)) return false;
  return /safari/i.test(ua);
}

export function canOfferInstall() {
  return !isStandaloneApp();
}

function steps(kind) {
  if (kind === "ios-safari") {
    return html`<p>${t("install.ios.lead")}</p>
      <ol class="install-steps">
        <li>${t("install.ios.share")}</li>
        <li>${t("install.ios.home")}</li>
        <li>${t("install.ios.add")}</li>
      </ol>`;
  }
  if (kind === "ios-other") {
    return html`<p>${t("install.iosOther.lead")}</p>
      <ol class="install-steps">
        <li>${t("install.iosOther.open")}</li>
        <li>${t("install.iosOther.share")}</li>
        <li>${t("install.iosOther.home")}</li>
      </ol>`;
  }
  if (/android/i.test(navigator.userAgent || "")) {
    return html`<p>${t("install.android.lead")}</p>
      <ol class="install-steps">
        <li>${t("install.android.menu")}</li>
        <li>${t("install.android.install")}</li>
        <li>${t("install.android.confirm")}</li>
      </ol>`;
  }
  return html`<p>${t("install.menu")}</p>`;
}

export function installKind(prompt) {
  if (prompt) return "native";
  if (isIosDevice()) return isIosSafari() ? "ios-safari" : "ios-other";
  return "menu";
}

export function openInstallHelp(kind) {
  openModal({
    title: t("install.title"),
    body: html`${steps(kind)}
      <div class="actions"><button type="button" class="btn btn-primary" data-close>${t("install.gotIt")}</button></div>`,
  });
}

export async function runInstall(prompt) {
  if (isStandaloneApp()) return "installed";
  if (prompt) {
    prompt.prompt();
    try {
      const choice = await prompt.userChoice;
      return choice?.outcome || "dismissed";
    } catch {
      return "dismissed";
    }
  }
  openInstallHelp(installKind(null));
  return "help";
}
