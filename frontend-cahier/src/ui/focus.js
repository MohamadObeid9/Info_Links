const KEYS = ["data-action", "data-course", "data-lang", "data-value", "data-checklist", "data-key", "data-kind", "data-id", "data-index", "name", "value", "href"];

export function focusKey(el) {
  if (!el || el === document.body || el === document.documentElement || !el.tagName) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const parts = KEYS.filter((k) => el.hasAttribute(k)).map((k) => `[${k}="${CSS.escape(el.getAttribute(k))}"]`);
  return parts.length ? el.tagName.toLowerCase() + parts.join("") : null;
}

export function focusRef(el) {
  const key = focusKey(el);
  if (!key) return null;
  const index = [...document.querySelectorAll(key)].indexOf(el);
  return { key, index: Math.max(0, index) };
}

export function restoreFocus(ref) {
  if (!ref) return;
  const matches = document.querySelectorAll(ref.key);
  (matches[ref.index] || matches[0])?.focus({ preventScroll: true });
}

export function keepFocus(render) {
  const ref = focusRef(document.activeElement);
  render();
  if (!ref || (document.activeElement && document.activeElement !== document.body)) return;
  restoreFocus(ref);
}
