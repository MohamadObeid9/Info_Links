import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource-variable/cairo/index.css";
import "@fontsource-variable/readex-pro/index.css";
import "@fontsource-variable/caveat/index.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/directory.css";
import "./styles/components.css";
import "./styles/motion.css";

import { html, mount } from "./core/html.js";
import { state, set, subscribe, isRegistered } from "./core/state.js";
import { t } from "./core/i18n.js";
import { startPreferences, chooseLanguage, chooseTheme } from "./core/preferences.js";
import { loadContent, loadCollection } from "./core/api.js";
import { buildCatalog } from "./core/data.js";
import { startRouter, navigate, href, parse } from "./core/router.js";
import { bootstrap, signOut, toggleFavorite } from "./core/session.js";
import { trackView, trackSearch, startAnalytics, trackPwaInstall } from "./core/analytics.js";
import { keepFocus } from "./ui/focus.js";
import { renderMastheadOnce, renderMasthead, renderFooter } from "./ui/shell.js";
import { openAuth, requireStudent } from "./ui/auth.js";
import { openLink, openPublicLink } from "./ui/links.js";
import { canOfferInstall, runInstall } from "./ui/install.js";
import { toast } from "./ui/toast.js";
import { suggestCompany, suggestChecklist } from "./ui/suggest.js";
import { directoryView } from "./views/directory.js";
import { extraView, communityView, companiesView, favoritesView, tipsView, sidebar, setCompanyFilter } from "./views/sections.js";
import { checklistsView, toggleTick, toggleOpen, readTicks, checklistUrl } from "./views/checklists.js";
import { aboutView } from "./views/about.js";
import {
  adminGateView,
  adminView,
  adminGate,
  adminLogin,
  adminLogout,
  setAdminTab,
  loadAdminTab,
  adminToken,
  adminDash,
  bindAdminUi,
  runAdminAction,
  submitAdminForm,
} from "./views/admin.js";
import { serviceLinks } from "./views/parts.js";
import {
  reportView, feedbackView, report, feedback, prefillReport, reportProblem, reportPayload, resetReport, feedbackProblem, send,
} from "./views/forms.js";

startPreferences();

let installPrompt = null;
let adminSearchTimer = 0;
const main = document.getElementById("main");

function skeleton() {
  return html`<div class="skeleton" aria-busy="true" aria-label="${t("loading")}">
    ${[0, 1, 2].map(() => html`<div class="sk-sem"><div class="sk-num"></div><div class="sk-lines"><span></span><span></span><span></span><span></span></div></div>`)}
  </div>`;
}

function homeView() {
  switch (state.tab) {
    case "extra": return extraView();
    case "community": return communityView();
    case "companies": return state.available.companies ? companiesView() : directoryView();
    case "checklists": return state.available.checklists ? checklistsView() : directoryView();
    case "tips": return tipsView({ canInstall: canOfferInstall() });
    case "favorites": return favoritesView();
    default: return directoryView();
  }
}

function render() {
  keepFocus(paint);
}

let enterLevel = "";
let enterTimer = 0;

function markEnter(level) {
  enterLevel = level;
}

function applyEnter() {
  clearTimeout(enterTimer);
  if (enterLevel) {
    document.body.dataset.enter = enterLevel;
    enterLevel = "";
    enterTimer = setTimeout(() => delete document.body.dataset.enter, 1100);
  } else {
    delete document.body.dataset.enter;
  }
}

function paint() {
  applyEnter();
  renderMasthead();
  document.querySelector(".skip").textContent = t("nav.skip");
  document.getElementById("sidebar").setAttribute("aria-label", t("tab.community"));
  let view;
  if (state.loadError) view = html`<div class="empty"><p class="empty-title">${t("error.load")}</p><p><button class="btn" data-action="reload">${t("action.retry")}</button></p></div>`;
  else if (state.loading) view = skeleton();
  else if (state.view === "report") view = reportView();
  else if (state.view === "feedback") view = feedbackView();
  else if (state.view === "about") view = aboutView();
  else if (state.view === "admin-gate") view = adminGateView();
  else if (state.view === "admin") view = adminView();
  else view = homeView();
  mount(main, view);
  mount(document.getElementById("sidebar"), state.loading || state.view === "admin" || state.view === "admin-gate" ? "" : sidebar());
  renderFooter();
  document.title = titleFor();
}

function titleFor() {
  const base = "Info Links";
  if (state.view === "report") return `${t("report.title")} · ${base}`;
  if (state.view === "feedback") return `${t("feedback.title")} · ${base}`;
  if (state.view === "about") return `${t("about.title")} · ${base}`;
  if (state.view === "admin-gate") return `${t("admin.gate.title")} · ${base}`;
  if (state.view === "admin") return `${t("admin.title")} · ${base}`;
  const program = state.catalog?.programBySlug.get(state.tab);
  if (program) return `${program.name} · ${base}`;
  if (state.tab !== "all" && state.available[state.tab] !== false) return `${t(`tab.${state.tab}`)} · ${base}`;
  return `${base} · ${t("home.titleShort")}`;
}

subscribe(render);

function onRoute(route, { initial, pop } = {}) {
  const params = new URL(location.href).searchParams;
  if (route.view === "report") prefillReport(params);
  const query = params.get("q") || "";
  const box = document.getElementById("q");
  if (box && box.value !== query) box.value = query;
  const changed = route.view !== state.view || route.tab !== state.tab;
  if (!state.loading) {
    if (changed) markEnter("page");
    else if (route.yearId !== state.yearId || route.semesterId !== state.semesterId) markEnter("filter");
  }
  set({ ...route, query });
  trackView(route.view === "home" ? route.tab : route.view);
  if (route.view === "admin" && adminToken()) {
    loadAdminTab().then(() => set({}));
  }
  if (initial || pop) return;
  if (location.hash) {
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView()));
    return;
  }
  window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  if (changed && document.activeElement?.id !== "q") requestAnimationFrame(() => main.focus({ preventScroll: true }));
}

async function softReloadCatalog() {
  const content = await loadContent();
  const catalog = buildCatalog(content);
  const services = await loadCollection("services", content.services);
  set({
    catalog,
    services: (services || []).filter((s) => s.status !== "frozen").sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)),
  });
}

bindAdminUi({
  softReload: softReloadCatalog,
  paint: () => set({}),
  catalog: () => state.catalog,
});

async function loadAll() {
  set({ loading: true, loadError: "" });
  const session = bootstrap();
  try {
    const content = await loadContent();
    const catalog = buildCatalog(content);
    const [services, companies, checklists] = await Promise.all([
      loadCollection("services", content.services),
      loadCollection("companies"),
      loadCollection("checklists"),
    ]);
    await session;
    startAnalytics();
    markEnter("first");
    set({
      catalog,
      services: (services || []).filter((s) => s.status !== "frozen").sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)),
      companies: companies || [],
      checklists: [...(checklists || [])].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)),
      available: { companies: companies !== null, checklists: checklists !== null },
      loading: false,
    });
    if (state.view === "report") prefillReport(new URL(location.href).searchParams);
  } catch {
    await session.catch(() => {});
    set({ loading: false, loadError: "load" });
  }
}

const actions = {
  "set-lang": (el) => chooseLanguage(el.dataset.lang),
  "set-theme": (el) => {
    const menu = el.closest("details");
    if (menu) {
      menu.open = false;
      menu.querySelector("summary")?.focus({ preventScroll: true });
    }
    chooseTheme(el.dataset.value);
  },
  "sign-in": async (el) => {
    await bootstrap();
    if (isRegistered()) return;
    openAuth({ reason: el.dataset.reason || "", mode: "login" });
  },
  "sign-out": async () => {
    await signOut();
    toast(t("auth.signedOut"));
  },
  "open-link": (el, e) => {
    e.preventDefault();
    const link = state.catalog.linkIndex.get(`${el.dataset.kind}:${el.dataset.id}`);
    if (link) openLink(link, el.dataset.program);
  },
  "open-public-link": (el, e) => {
    e.preventDefault();
    openPublicLink(el.href);
  },
  "open-service": (el, e) => {
    e.preventDefault();
    const s = state.services.find((x) => String(x.id) === el.dataset.id);
    const l = s && serviceLinks(s)[Number(el.dataset.index)];
    if (l) openLink({ url: l.url, label: l.label, type: "other", kind: "service", id: s.id, context: el.dataset.context });
  },
  "open-company": (el, e) => {
    e.preventDefault();
    const c = state.companies.find((x) => String(x.id) === el.dataset.id);
    if (c) openLink({ url: c.url, label: c.name, type: "other", kind: "company", id: c.id });
  },
  "open-checklist-link": (el, e) => {
    e.preventDefault();
    const url = checklistUrl(el.dataset.checklist, el.dataset.key);
    if (!url) return;
    const u = new URL(url);
    const onSite = u.host === location.host || u.host === "infolinks.app" || u.host === "www.infolinks.app";
    if (onSite) navigate(u.pathname + u.search);
    else openLink({ url, type: "other", kind: "checklist" });
  },
  star: async (el) => {
    const id = Number(el.dataset.course);
    const go = async () => {
      try {
        await toggleFavorite(id);
        const course = state.catalog.courseById.get(id);
        toast(t(state.favorites.has(id) ? "star.added" : "star.removed", { code: course?.code || "" }));
      } catch {
        toast(t("error.network"), { error: true });
      }
    };
    if (isRegistered()) go();
    else requireStudent("star", go);
  },
  "company-filter": (el) => {
    setCompanyFilter(el.dataset.value);
    set({});
  },
  "suggest-company": () => suggestCompany(),
  "suggest-checklist": () => suggestChecklist(),
  install: async () => {
    const prompt = installPrompt;
    const outcome = await runInstall(prompt);
    if (prompt) installPrompt = null;
    if (outcome === "accepted") trackPwaInstall();
    set({});
  },
  reload: () => loadAll(),
  "admin-tab": (el) => {
    clearTimeout(adminSearchTimer);
    setAdminTab(el.dataset.tab);
    loadAdminTab().then(() => set({}));
  },
  "admin-logout": () => {
    adminLogout();
    set({});
  },
};

document.addEventListener("click", (e) => {
  const themeMenu = document.querySelector(".theme-menu[open]");
  if (themeMenu && !themeMenu.contains(e.target)) themeMenu.open = false;
  const el = e.target.closest?.("[data-action]");
  if (!el || el.tagName === "INPUT" || el.tagName === "SELECT") return;
  const name = el.dataset.action;
  const fn = actions[name];
  if (fn) fn(el, e);
  else if (name?.startsWith("admin-")) runAdminAction(el);
  if (el.closest(".account .menu")) el.closest("details").open = false;
});

const input = () => document.getElementById("q");
function onSearchInput() {
  const query = input().value;
  if (state.view !== "home") navigate("/");
  set({ query });
  trackSearch(query);
  const url = new URL(location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  history.replaceState(null, "", url.pathname + url.search);
}

document.addEventListener("input", (e) => {
  if (e.target.id === "q") return onSearchInput();
  const d = e.target.dataset?.draft;
  if (d === "report" && e.target.type !== "checkbox" && e.target.type !== "radio" && e.target.tagName !== "SELECT") report[e.target.name] = e.target.value;
  if (d === "feedback" && e.target.name === "message") feedback.message = e.target.value;
  if (d === "admin-gate") adminGate[e.target.name] = e.target.value;
  if (d === "admin-search") {
    adminDash.search = e.target.value;
    clearTimeout(adminSearchTimer);
    const local = adminDash.tab === "courses" || adminDash.tab === "extra";
    const start = e.target.selectionStart;
    const end = e.target.selectionEnd;
    adminSearchTimer = setTimeout(() => {
      const restore = () => {
        const box = document.querySelector('input[name="admin-search"]');
        if (!box) return;
        box.focus({ preventScroll: true });
        if (start != null && end != null) box.setSelectionRange(start, end);
      };
      if (local) {
        set({});
        requestAnimationFrame(restore);
        return;
      }
      adminDash.offset = 0;
      loadAdminTab().then(() => {
        set({});
        requestAnimationFrame(restore);
      });
    }, 180);
  }
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset?.action === "tick") {
    toggleTick(el.dataset.checklist, el.dataset.key, el.checked);
    return set({});
  }
  if (el.dataset?.draft === "report") {
    if (el.type === "checkbox") {
      report.content = el.checked ? [...new Set([...report.content, el.value])] : report.content.filter((c) => c !== el.value);
      return;
    }
    report[el.name] = el.value;
    const order = ["programId", "yearId", "semesterId", "courseId"];
    const i = order.indexOf(el.name);
    if (i !== -1) order.slice(i + 1).forEach((k) => (report[k] = ""));
    if (i !== -1) report.linkId = "";
    if (el.tagName === "SELECT" && i !== -1) set({});
    return;
  }
  if (el.dataset?.draft === "feedback") {
    if (el.name === "category") feedback.category = el.value;
    else if (el.name === "rating") feedback.rating = Number(el.value);
    else return;
    set({});
  }
  if (el.dataset?.action === "admin-course-cascade") runAdminAction(el);
});

document.addEventListener("mouseover", (e) => {
  const star = e.target.closest?.("[data-star]");
  const hover = star ? Number(star.dataset.star) : 0;
  if (!e.target.closest?.("[data-stars]") && !feedback.hover) return;
  if (hover === feedback.hover) return;
  feedback.hover = hover;
  document.querySelectorAll("[data-star]").forEach((s) => s.classList.toggle("is-lit", Number(s.dataset.star) <= (hover || feedback.rating)));
  const label = document.querySelector(".stars-label");
  if (label) label.textContent = hover || feedback.rating ? t(`feedback.rating.${hover || feedback.rating}`) : "";
});

document.addEventListener("toggle", (e) => {
  const card = e.target;
  if (card.dataset?.checklistCard) toggleOpen(Number(card.dataset.checklistCard), card.open);
}, true);

document.addEventListener("submit", async (e) => {
  const form = e.target;
  if (form.id === "search-form") {
    e.preventDefault();
    input().blur();
    return;
  }
  const kind = form.dataset.form;
  if (!kind) return;
  e.preventDefault();
  const error = form.querySelector(".form-error");
  const fail = (key) => {
    error.textContent = t(key);
    error.hidden = false;
    error.tabIndex = -1;
    error.focus();
  };
  if (kind === "report") {
    const problem = reportProblem();
    if (problem) return fail(problem);
    requireStudent(report.mode === "add" ? "add" : "report", async () => {
      report.sending = true;
      set({});
      try {
        const [path, body] = reportPayload();
        await send(path, body);
        const msg = report.mode === "add" ? "add.sent" : "report.sent";
        resetReport();
        const url = new URL(location.href);
        if (url.searchParams.has("course")) {
          url.searchParams.delete("course");
          history.replaceState(null, "", url.pathname + url.search);
        }
        toast(t(msg));
      } catch (err) {
        report.sending = false;
        toast(err.status === 429 ? t("auth.error.slow") : t("error.network"), { error: true });
      }
      set({});
    });
  }
  if (kind === "feedback") {
    const problem = feedbackProblem();
    if (problem) return fail(problem);
    requireStudent("feedback", async () => {
      feedback.sending = true;
      set({});
      try {
        await send("/api/feedback", { category: feedback.category, rating: feedback.rating, message: feedback.message.trim() });
        Object.assign(feedback, { category: "", rating: 0, hover: 0, message: "", sending: false });
        toast(t("feedback.sent"));
      } catch (err) {
        feedback.sending = false;
        toast(err.status === 429 ? t("auth.error.slow") : t("error.network"), { error: true });
      }
      set({});
    });
  }
  if (kind === "admin-gate") {
    set({});
    await adminLogin();
    set({});
    if (adminGate.error && error) {
      error.textContent = adminGate.error;
      error.hidden = false;
    }
    return;
  }
  if (kind?.startsWith("admin-")) {
    await submitAdminForm(form);
  }
});

document.addEventListener("keydown", (e) => {
  const themeMenu = e.key === "Escape" && document.querySelector(".theme-menu[open]");
  if (themeMenu) {
    themeMenu.open = false;
    themeMenu.querySelector("summary")?.focus();
    return;
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) {
    e.preventDefault();
    input().focus();
    input().select();
  } else if (e.key === "Escape" && document.activeElement === input() && input().value) {
    input().value = "";
    onSearchInput();
  }
});

const phone = matchMedia("(max-width: 760px)");
phone.addEventListener("change", () => set({ mobile: phone.matches }));
set({ mobile: phone.matches });

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  set({});
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  trackPwaInstall();
  set({});
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  import("virtual:pwa-register").then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}

renderMastheadOnce();
startRouter(onRoute);
bootstrap();
loadAll();

export { parse, href, readTicks };
