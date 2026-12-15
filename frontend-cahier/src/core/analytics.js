import { request } from "./api.js";
import { isRegistered } from "./state.js";

function send(path, body) {
  request(path, { method: "POST", body }).catch(() => {});
}

let lastPage = "";
let ready = false;
let pendingPage = "";

export function startAnalytics() {
  ready = true;
  if (pendingPage) trackView(pendingPage);
}

export function trackView(page) {
  if (!ready) {
    pendingPage = page;
    return;
  }
  if (page === lastPage) return;
  lastPage = page;
  send("/api/page_views", { page });
}

export function trackLinkClick(link, programId) {
  if (!isRegistered() || (link.kind !== "link" && link.kind !== "extra_link")) return;
  const body = link.kind === "extra_link" ? { extra_link_id: link.id } : { link_id: link.id };
  if (Number(programId) > 0) body.program_id = Number(programId);
  send("/api/link_clicks", body);
}

export function trackServiceClick(serviceId, context) {
  send("/api/service_clicks", { service_id: serviceId, page_context: context });
}

let searchTimer = 0;
export function trackSearch(query) {
  clearTimeout(searchTimer);
  const q = String(query || "").trim();
  if (q.length < 2) return;
  searchTimer = setTimeout(() => send("/api/search_events", { query: q }), 1200);
}
