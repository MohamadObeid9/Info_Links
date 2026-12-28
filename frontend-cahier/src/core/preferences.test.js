import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { state } from "./state.js";
import { startPreferences, chooseLanguage, chooseTheme, syncPreferences } from "./preferences.js";

const profile = (over = {}) => ({ id: 7, prefered_lang: "eng", prefered_theme: "system", ...over });
const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(init.body));

async function load(user, mode) {
  state.user = user;
  await syncPreferences(user, mode);
}

describe("preferences", () => {
  beforeEach(() => {
    localStorage.clear();
    Object.assign(state, { user: null, lang: "en", themePref: "system" });
    startPreferences();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves choices to the profile", async () => {
    await load(profile(), "resume");
    await chooseLanguage("fr");
    await chooseTheme("dark");
    await chooseLanguage("en");
    expect(fetch.mock.calls[0][0]).toBe("/api/users/me/preferences");
    expect(bodies()).toEqual([{ prefered_lang: "fr" }, { prefered_theme: "dark" }, { prefered_lang: "eng" }]);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("adopts the profile on sign-in", async () => {
    await load(profile({ prefered_lang: "ar", prefered_theme: "light" }), "adopt");
    expect(state.lang).toBe("ar");
    expect(state.themePref).toBe("light");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("carries current choices onto a new guest", async () => {
    await load(profile({ prefered_lang: "fr", prefered_theme: "dark" }), "adopt");
    await load(profile({ id: 8 }), "carry");
    expect(bodies()).toEqual([{ prefered_lang: "fr", prefered_theme: "dark" }]);
  });

  it("migrates older local choices once", async () => {
    localStorage.setItem("il.lang", "fr");
    localStorage.setItem("il.theme", "dark");
    Object.assign(state, { lang: "fr", themePref: "dark" });
    await load(profile(), "resume");
    expect(bodies()).toEqual([{ prefered_lang: "fr", prefered_theme: "dark" }]);
    await load(profile(), "resume");
    expect(state.lang).toBe("en");
    expect(state.themePref).toBe("system");
  });

  it("retries a failed save on the next load", async () => {
    await load(profile(), "resume");
    fetch.mockImplementationOnce(async () => new Response("{}", { status: 500 }));
    await chooseTheme("dark");
    await load(profile(), "resume");
    expect(state.themePref).toBe("dark");
    expect(bodies().at(-1)).toEqual({ prefered_theme: "dark" });
  });
});
