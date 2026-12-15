import en from "../i18n/en.js";
import fr from "../i18n/fr.js";
import ar from "../i18n/ar.js";

export const LANGUAGES = [
  { code: "en", short: "EN", name: "English" },
  { code: "fr", short: "FR", name: "Français" },
  { code: "ar", short: "ع", name: "العربية" },
];

const DICTS = { en, fr, ar };
let lang = "en";
let dict = en;
let plurals = new Intl.PluralRules("en");

export function setLanguage(code) {
  lang = DICTS[code] ? code : "en";
  dict = DICTS[lang];
  plurals = new Intl.PluralRules(lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  return lang;
}

export const currentLanguage = () => lang;

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? "")) : s);

export function t(key, vars) {
  return fill(dict[key] ?? en[key] ?? key, vars);
}

export function tn(key, count, vars = {}) {
  const form = plurals.select(count);
  const s = dict[`${key}.${form}`] ?? dict[`${key}.other`] ?? en[`${key}.${new Intl.PluralRules("en").select(count)}`] ?? en[`${key}.other`] ?? key;
  return fill(s, { count, ...vars });
}
