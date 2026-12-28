const VALID_VIEWS = ["home", "report-submit", "feedback", "about", "admin-gate", "admin"];

// When this UI is mounted at /old, its views stay under that prefix.
function basePath(pathname) {
  return pathname === "/old" || pathname.startsWith("/old/") ? "/old" : "";
}

export function pathView(pathname = window.location.pathname) {
  const path = pathname.slice(basePath(pathname).length).replace(/^\//, "");
  return VALID_VIEWS.includes(path) ? path : "home";
}

export function viewPath(view, pathname = window.location.pathname) {
  const base = basePath(pathname);
  if (view === "home") return base || "/";
  return `${base}/${view}`;
}
