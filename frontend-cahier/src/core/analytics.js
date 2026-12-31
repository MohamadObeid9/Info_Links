import { request } from "./api.js";
import { state, isRegistered } from "./state.js";

function send(path, body) {
  request(path, { method: "POST", body }).catch(() => {});
}

const VIEW_COOLDOWN_MS = 60 * 60 * 1000;
const PV_TRACKED_KEY = "pv_tracked";

let lastPage = "";
let ready = false;
let pendingPage = "";

export function startAnalytics() {
  ready = true;
  if (pendingPage) trackView(pendingPage);
  if (isStandaloneApp()) trackPwaInstall();
}

function userId() {
  const id = Number(state.user?.id);
  return Number.isFinite(id) ? id : null;
}

function readVisitGuard() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PV_TRACKED_KEY) || "null");
    const id = Number(parsed?.id);
    const at = Number(parsed?.at);
    if (!Number.isFinite(id) || !Number.isFinite(at)) return null;
    return { id, at };
  } catch {
    return null;
  }
}

function writeVisitGuard(uid) {
  try {
    localStorage.setItem(PV_TRACKED_KEY, JSON.stringify({ id: uid, at: Date.now() }));
  } catch {
    /* private mode */
  }
}

function visitRecentlyTracked(uid) {
  const prev = readVisitGuard();
  return Boolean(prev && prev.id === uid && Date.now() - prev.at < VIEW_COOLDOWN_MS);
}

export function trackView(page) {
  if (!ready) {
    pendingPage = page;
    return;
  }
  if (page === lastPage) return;
  lastPage = page;
  const uid = userId();
  if (uid == null) return;
  if (visitRecentlyTracked(uid)) return;
  request("/api/page_views", { method: "POST", body: { page } })
    .then(() => writeVisitGuard(uid))
    .catch(() => {});
}

export function isStandaloneApp() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function pwaInstallKey(uid) {
  return `infolinks_pwa_install_tracked:${uid ?? "anon"}`;
}

let pwaInflight = null;

export function trackPwaInstall() {
  const uid = userId();
  const key = pwaInstallKey(uid);
  try {
    if (localStorage.getItem(key) === "1") return;
  } catch {
    /* private mode */
  }
  if (pwaInflight) return pwaInflight;
  pwaInflight = request("/api/pwa_install_events", { method: "POST", body: {} })
    .then(() => {
      try {
        localStorage.setItem(key, "1");
      } catch {
        /* private mode */
      }
    })
    .catch(() => {})
    .finally(() => {
      pwaInflight = null;
    });
  return pwaInflight;
}

export function trackLinkClick(link, programId) {
  if (!isRegistered() || (link.kind !== "link" && link.kind !== "extra_link")) return;
  const body = link.kind === "extra_link" ? { extra_link_id: link.id } : { link_id: link.id };
  if (Number(programId) > 0) body.program_id = Number(programId);
  send("/api/link_clicks", body);
}

export function trackServiceClick(serviceId, context, { url = "", target = "" } = {}) {
  const body = { service_id: serviceId, page_context: context };
  if (url) {
    body.url = url;
    body.clicked_url = url;
  }
  if (target) body.link_target = target;
  send("/api/service_clicks", body);
}

let searchTimer = 0;
export function trackSearch(query) {
  clearTimeout(searchTimer);
  const q = String(query || "").trim();
  if (q.length < 2) return;
  searchTimer = setTimeout(() => send("/api/search_events", { query: q }), 1200);
}
