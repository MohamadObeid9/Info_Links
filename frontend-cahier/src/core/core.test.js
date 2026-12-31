import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { html, esc, raw } from "./html.js";
import { buildCatalog, semesterNumeral, contentTypes } from "./data.js";
import { fold, matches, highlight, searchCourses } from "./search.js";
import { parse, href } from "./router.js";
import en from "../i18n/en.js";
import fr from "../i18n/fr.js";
import ar from "../i18n/ar.js";

const dataset = JSON.parse(readFileSync("../db/test-data.json", "utf8"));

describe("html", () => {
  it("escapes every interpolated value", () => {
    const evil = `<img src=x onerror="alert(1)">`;
    expect(String(html`<p title="${evil}">${evil}</p>`)).toBe(
      "<p title=\"&lt;img src=x onerror=&quot;alert(1)&quot;&gt;\">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>",
    );
  });

  it("keeps nested templates and lists as markup", () => {
    const items = ["a", "<b>"].map((x) => html`<li>${x}</li>`);
    expect(String(html`<ul>${items}</ul>`)).toBe("<ul><li>a</li><li>&lt;b&gt;</li></ul>");
  });

  it("renders null as nothing and booleans as attribute values", () => {
    expect(String(html`${null}${undefined}<b aria-pressed="${true}">${false}</b>`)).toBe('<b aria-pressed="true">false</b>');
  });

  it("only trusts raw() on purpose", () => {
    expect(String(html`${raw("<br>")}`)).toBe("<br>");
    expect(esc("`'")).toBe("&#96;&#39;");
  });
});

describe("buildCatalog with the real dataset", () => {
  const catalog = buildCatalog(dataset);

  it("builds programs -> years -> semesters -> courses in display order", () => {
    expect(catalog.programs.map((p) => p.name)).toEqual(["Licence Info", "Master AISL", "Master IRSM"]);
    const licence = catalog.programs[0];
    expect(licence.years.map((y) => y.name)).toEqual(["1ère Année", "2ème Année", "3ème Année"]);
    for (const p of catalog.programs)
      for (const y of p.years)
        for (const s of y.semesters) {
          const orders = s.courses.map((c) => c.displayOrder);
          expect(orders).toEqual([...orders].sort((a, b) => a - b));
        }
  });

  it("shares links between placements of the same course (links join on course id)", () => {
    const shared = buildCatalog({
      programs: [{ id: 1, name: "Licence Info", slug: "licence", display_order: 1 }],
      years: [{ id: 1, program_id: 1, name: "3ème Année", display_order: 1 }],
      semesters: [
        { id: 1, year_id: 1, name: "Semestre 5", display_order: 1 },
        { id: 2, year_id: 1, name: "Semestre 6", display_order: 2 },
      ],
      courses: [
        { id: 7, placement_id: 70, semester_id: 1, name: "Anglais", code: "UTC503", is_optional: false, display_order: 1 },
        { id: 7, placement_id: 71, semester_id: 2, name: "Anglais", code: "UTC503", is_optional: false, display_order: 1 },
      ],
      links: [{ id: 1, course_id: 7, type: "drive", url: "https://drive.google.com/x", label: "Drive", note: "", display_order: 1, content_type: "td" }],
    });
    const utc = shared.placements.filter((p) => p.code === "UTC503");
    expect(utc.length).toBe(2);
    expect(new Set(utc.map((p) => p.links))).toHaveProperty("size", 1);
    expect(utc[0].links).toHaveLength(1);
  });

  it("indexes every link and extra link for click handling", () => {
    expect(catalog.linkIndex.size).toBe(dataset.links.length + dataset.extra_links.length);
  });

  it("copes with an empty payload", () => {
    const empty = buildCatalog({});
    expect(empty.programs).toEqual([]);
    expect(empty.counts).toEqual({ courses: 0, links: 0 });
  });

  it("reads semester numerals and content types", () => {
    expect(semesterNumeral("Semestre 5")).toBe("5");
    expect(semesterNumeral("Semestres 6-7 (Communs)")).toBe("6–7");
    expect(contentTypes("exams, td,bogus")).toEqual(["td", "exams"]);
    expect(contentTypes("sessions,td")).toEqual(["td"]);
    expect(contentTypes(null)).toEqual([]);
  });
});

describe("search", () => {
  const catalog = buildCatalog(dataset);

  it("ignores case, French accents and Arabic letter variants", () => {
    expect(fold("Données")).toBe("donnees");
    expect(fold("أإآ")).toBe("ااا");
    expect(matches("donnees base", "NFA008", "Base de Données BDD")).toBe(true);
    expect(matches("java 9", "NFA031", "Java 1")).toBe(false);
  });

  it("puts code matches first", () => {
    const results = searchCourses(catalog, "nfa0");
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((c) => c.code.toLowerCase().startsWith("nfa0"))).toBe(true);
  });

  it("highlights matches and still escapes the text", () => {
    expect(String(highlight("Java <1>", "java"))).toBe("<mark>Java</mark> &lt;1&gt;");
    expect(String(highlight("Base de Données", "donnees"))).toBe("Base de <mark>Données</mark>");
  });
});

describe("router", () => {
  it("round-trips tab, year and semester", () => {
    const url = href({ tab: "licence", yearId: 3, semesterId: 7 });
    expect(url).toBe("/licence?year=3&sem=7");
    expect(parse(url)).toEqual({ view: "home", tab: "licence", yearId: 3, semesterId: 7 });
  });

  it("maps the brief's routes", () => {
    expect(parse("/tips").tab).toBe("tips");
    expect(parse("/extra").tab).toBe("extra");
    expect(parse("/favorites").tab).toBe("favorites");
    expect(parse("/report-submit?mode=add").view).toBe("report");
    expect(parse("/feedback/").view).toBe("feedback");
    expect(parse("/admin-gate").view).toBe("admin-gate");
    expect(parse("/admin").view).toBe("admin");
    expect(parse("/about").view).toBe("about");
    expect(href({ view: "feedback" })).toBe("/feedback");
    expect(href({ view: "about" })).toBe("/about");
    expect(href({ tab: "checklists" })).toBe("/checklists");
    expect(href({ tab: "community" })).toBe("/community");
    expect(href({ tab: "all" })).toBe("/");
  });

  it("still reads legacy ?tab= bookmarks", () => {
    expect(parse("/?tab=extra").tab).toBe("extra");
  });

  it("ignores junk ids", () => {
    expect(parse("/?year=abc&sem=-2")).toMatchObject({ yearId: null, semesterId: null });
  });
});

describe("translations", () => {
  const base = (keys) => new Set(keys.map((k) => k.replace(/\.(zero|one|two|few|many|other)$/, "")));
  const enKeys = base(Object.keys(en));

  for (const [name, dict] of Object.entries({ fr, ar })) {
    it(`${name} has every English string`, () => {
      const missing = [...enKeys].filter((k) => !base(Object.keys(dict)).has(k));
      expect(missing).toEqual([]);
    });

    it(`${name} keeps the same {placeholders}`, () => {
      for (const [k, v] of Object.entries(dict)) {
        const enValue = en[k] ?? en[k.replace(/\.(zero|one|two|few|many)$/, ".other")];
        if (!enValue) continue;
        const want = new Set(enValue.match(/\{\w+\}/g) || []);
        const got = new Set(v.match(/\{\w+\}/g) || []);
        for (const p of got) expect(want.has(p) || p === "{count}", `${name}:${k} has ${p}`).toBe(true);
      }
    });
  }
});
