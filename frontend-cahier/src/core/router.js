const PATH_TABS = { "/tips": "tips", "/checklists": "checklists" };
const TAB_PATHS = Object.fromEntries(Object.entries(PATH_TABS).map(([p, t]) => [t, p]));
const PATH_VIEWS = { "/report-submit": "report", "/feedback": "feedback" };
const VIEW_PATHS = Object.fromEntries(Object.entries(PATH_VIEWS).map(([p, v]) => [v, p]));

export const isAdminPath = (path) => path === "/admin" || path === "/admin-gate" || path.startsWith("/admin/");

const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function parse(url) {
  const u = new URL(url, "http://x");
  const path = u.pathname.replace(/\/+$/, "") || "/";
  if (isAdminPath(path)) return { view: "admin", tab: "all", yearId: null, semesterId: null };
  if (PATH_VIEWS[path]) return { view: PATH_VIEWS[path], tab: "all", yearId: null, semesterId: null };
  const tab = PATH_TABS[path] || u.searchParams.get("tab") || "all";
  return { view: "home", tab, yearId: toId(u.searchParams.get("year")), semesterId: toId(u.searchParams.get("sem")) };
}

export function href({ view = "home", tab = "all", yearId = null, semesterId = null } = {}) {
  if (view !== "home") return VIEW_PATHS[view] || "/";
  if (TAB_PATHS[tab]) return TAB_PATHS[tab];
  const q = new URLSearchParams();
  if (tab && tab !== "all") q.set("tab", tab);
  if (yearId) q.set("year", yearId);
  if (semesterId) q.set("sem", semesterId);
  const s = q.toString();
  return s ? `/?${s}` : "/";
}

let onChange = () => {};

export function startRouter(handler) {
  onChange = handler;
  window.addEventListener("popstate", () => onChange(parse(location.href), { pop: true }));
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[data-nav]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || isAdminPath(url.pathname)) return;
    e.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  });
  onChange(parse(location.href), { initial: true });
}

export function navigate(url, { replace = false } = {}) {
  if (url === location.pathname + location.search + location.hash) return;
  history[replace ? "replaceState" : "pushState"](null, "", url);
  onChange(parse(location.href), {});
}
