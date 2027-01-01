import { html, mount } from "../core/html.js";
import { t, LANGUAGES, currentLanguage } from "../core/i18n.js";
import { state, isRegistered } from "../core/state.js";
import { href } from "../core/router.js";
import { THEMES } from "../core/preferences.js";

export const GITHUB = "https://github.com/MohamadObeid9/Info_Links";
export const DESIGNER = "https://rachadghanem.com";
export const TELEGRAM = "https://t.me/Info_Links9";

const ADMIN_TOKEN_KEY = "infolinks_token";

function hasAdminSession() {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    if (payload.exp * 1000 > Date.now()) return true;
  } catch {
    /* ignore bad tokens */
  }
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  return false;
}

export function renderMastheadOnce() {
  mount(
    document.getElementById("masthead"),
    html`<div class="mast-row">
        <a class="label" data-nav href="/" id="home-label"><span class="label-name">Info Links</span><span class="label-sub">Cnam Liban</span></a>
        <form class="search" role="search" id="search-form">
          <label class="sr-only" for="q" id="q-label"></label>
          <span class="search-icon" aria-hidden="true">⌕</span>
          <input id="q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" />
          <kbd class="search-key" aria-hidden="true">/</kbd>
        </form>
        <div class="controls" id="controls"></div>
      </div>
      <nav class="tabs" id="tabs"></nav>`,
  );
}

const SEARCH_PLACEHOLDER = {
  extra: "search.extra",
  community: "search.community",
  companies: "search.companies",
  checklists: "search.checklists",
  favorites: "search.favorites",
};

export function renderMasthead() {
  const label = document.getElementById("home-label");
  label?.setAttribute("aria-label", t("nav.home"));
  const input = document.getElementById("q");
  const ph = t(SEARCH_PLACEHOLDER[state.tab] || "search.courses");
  input.placeholder = ph;
  document.getElementById("q-label").textContent = ph;
  if (input.value !== state.query && document.activeElement !== input) input.value = state.query;

  const lang = currentLanguage();
  const theme = THEMES.find((th) => th.code === state.themePref) || THEMES[0];
  const themeLabel = t("nav.themeCurrent", { theme: t(`theme.${theme.code}`) });
  const themeOpen = !!document.querySelector(".theme-menu[open]");
  mount(
    document.getElementById("controls"),
    html`<div class="lang" role="group" aria-label="${t("nav.language")}">
        ${LANGUAGES.map(
          (l) => html`<button type="button" class="lang-btn" data-action="set-lang" data-lang="${l.code}" aria-pressed="${l.code === lang}" lang="${l.code}" title="${l.name}">${l.short}</button>`,
        )}
      </div>
      <details class="theme-menu" ${themeOpen ? "open" : ""}>
        <summary class="icon-btn" id="theme-toggle" aria-label="${themeLabel}" title="${themeLabel}">
          <span aria-hidden="true">${theme.icon}</span>
        </summary>
        <div class="menu" role="group" aria-label="${t("nav.theme")}">
          ${THEMES.map(
            (th) => html`<button type="button" class="theme-option" data-action="set-theme" data-value="${th.code}" aria-pressed="${th.code === theme.code}">
              <span aria-hidden="true">${th.icon}</span><span>${t(`theme.${th.code}`)}</span>${th.code === theme.code ? html`<span class="theme-check" aria-hidden="true">✓</span>` : ""}
            </button>`,
          )}
        </div>
      </details>
      ${!state.sessionReady
        ? ""
        : isRegistered()
        ? html`<details class="account">
            <summary class="btn btn-small"><span class="avatar" aria-hidden="true">${(state.user.first_name || "?")[0]}</span><span class="account-name">${state.user.handle || state.user.first_name}</span></summary>
            <div class="menu">
              <a data-nav href="${href({ tab: "favorites" })}">⭐ ${t("tab.favorites")}</a>
              <button type="button" data-action="sign-out">${t("nav.signOut")}</button>
            </div>
          </details>`
        : html`<button type="button" class="btn btn-small btn-primary" data-action="sign-in">${t("nav.signInShort")}</button>`}`,
  );

  const tabs = document.getElementById("tabs");
  tabs.setAttribute("aria-label", t("nav.sections"));
  const current = state.view === "home" ? state.tab : "";
  const tab = (key, label, extraClass = "", icon = "") =>
    html`<a class="tab${extraClass}" data-nav href="${href({ tab: key })}" aria-current="${current === key ? "page" : "false"}">${icon ? html`<span class="tab-icon" aria-hidden="true">${icon}</span>` : ""}${label}</a>`;
  mount(
    tabs,
    html`<div class="tabs-track">
      ${tab("all", t("tab.all"))}
      ${(state.catalog?.programs || []).map((p) => tab(p.slug, p.name))}
      <span class="tabs-gap" aria-hidden="true"></span>
      ${tab("extra", t("tab.extra"), "", "📦")}
      ${tab("community", t("tab.community"), "", "🤝")}
      ${state.available.companies ? tab("companies", t("tab.companies"), "", "🏢") : ""}
      ${state.available.checklists ? tab("checklists", t("tab.checklists"), "", "✅") : ""}
      ${tab("tips", t("tab.tips"), "", "💡")}
      ${tab("favorites", t("tab.favorites"), " is-favorites", "⭐")}
    </div>`,
  );
  tabs.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function renderFooter() {
  const admin = hasAdminSession();
  mount(
    document.getElementById("foot"),
    html`<div class="foot-inner">
      <p class="foot-line">${t("foot.line")}</p>
      <nav class="foot-links" aria-label="${t("foot.more")}">
        <a data-nav href="/tips">${t("tab.tips")}</a>
        <a data-nav href="/about">${t("foot.about")}</a>
        <a href="${GITHUB}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="${TELEGRAM}" data-action="open-public-link" target="_blank" rel="noopener noreferrer">${t("platform.telegram")}</a>
        ${admin
          ? html`<a class="foot-staff" data-nav href="/admin">${t("foot.dashboard")}</a>`
          : html`<a class="foot-staff" data-nav href="/admin-gate">${t("foot.staff")}</a>`}
      </nav>
      <p class="foot-credit">${t("foot.design")} <a href="${DESIGNER}" data-action="open-public-link" target="_blank" rel="noopener noreferrer"><bdi dir="ltr">Rachad Ghanem</bdi></a></p>
    </div>`,
  );
}
