import { html, mount } from "../core/html.js";
import { t, LANGUAGES, currentLanguage } from "../core/i18n.js";
import { state, isRegistered } from "../core/state.js";
import { href } from "../core/router.js";

export const GITHUB = "https://github.com/MohamadObeid9/Info_Links";
export const DESIGNER = "https://rachadghanem.com";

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
  mount(
    document.getElementById("controls"),
    html`<div class="lang" role="group" aria-label="${t("nav.language")}">
        ${LANGUAGES.map(
          (l) => html`<button type="button" class="lang-btn" data-action="set-lang" data-lang="${l.code}" aria-pressed="${l.code === lang}" lang="${l.code}" title="${l.name}">${l.short}</button>`,
        )}
      </div>
      <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${t(state.theme === "dark" ? "nav.light" : "nav.dark")}" title="${t(state.theme === "dark" ? "nav.light" : "nav.dark")}">
        <span aria-hidden="true">${state.theme === "dark" ? "☀️" : "🌙"}</span>
      </button>
      ${isRegistered()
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

export function renderFooter({ canInstall }) {
  const admin = hasAdminSession();
  mount(
    document.getElementById("foot"),
    html`<div class="foot-inner">
      <p class="foot-line">${t("foot.line")}</p>
      <nav class="foot-links" aria-label="${t("foot.more")}">
        <a data-nav href="/report-submit">${t("foot.report")}</a>
        <a data-nav href="/report-submit?mode=add">${t("foot.add")}</a>
        <a data-nav href="/feedback">${t("foot.feedback")}</a>
        <a data-nav href="/tips">${t("tab.tips")}</a>
        <a data-nav href="/about">${t("foot.about")}</a>
        <a href="${GITHUB}" target="_blank" rel="noopener noreferrer">GitHub</a>
        ${canInstall ? html`<button type="button" class="link-btn" data-action="install">${t("tips.install.cta")}</button>` : ""}
        ${admin
          ? html`<a class="foot-staff" data-nav href="/admin">${t("foot.dashboard")}</a>`
          : html`<a class="foot-staff" data-nav href="/admin-gate">${t("foot.staff")}</a>`}
      </nav>
      <p class="foot-credit">${t("foot.design")} <a href="${DESIGNER}" target="_blank" rel="noopener noreferrer"><bdi dir="ltr">Rachad Ghanem</bdi></a></p>
    </div>`,
  );
}
