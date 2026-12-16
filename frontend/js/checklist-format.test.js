import { describe, it, expect } from "vitest";
import { parseChecklistText, formatChecklistItems, describeItems, sitePath } from "./checklist-format.js";

describe("parseChecklistText", () => {
  it("reads one item per line and skips blank lines", () => {
    expect(parseChecklistText("Print your ID in French\n\n  \nBring the money in euros\n")).toEqual([
      { text: "Print your ID in French" },
      { text: "Bring the money in euros" },
    ]);
  });

  it("nests dash, star, bullet and indented lines under the line above", () => {
    const items = parseChecklistText(
      "At least 18 credits among:\n- NSY103\n* NFP121\n• RCP101\n    RSX101\nRapport de stage",
    );
    expect(items).toEqual([
      {
        text: "At least 18 credits among:",
        children: [{ text: "NSY103" }, { text: "NFP121" }, { text: "RCP101" }, { text: "RSX101" }],
      },
      { text: "Rapport de stage" },
    ]);
  });

  it("splits a note after | and pulls out an http(s) link", () => {
    expect(
      parseChecklistText("- NSY103 · Linux | Ouverture, 1st semester · 6 credits | https://example.com/nsy103.pdf"),
    ).toEqual([
      {
        text: "NSY103 · Linux",
        note: "Ouverture, 1st semester · 6 credits",
        url: "https://example.com/nsy103.pdf",
      },
    ]);
  });

  it("finds a link anywhere on the line and drops trailing punctuation", () => {
    expect(parseChecklistText("Read the rules (https://example.com/rules).")).toEqual([
      { text: "Read the rules.", url: "https://example.com/rules" },
    ]);
  });

  it("keeps a line that is only a link, using the link as its text", () => {
    expect(parseChecklistText("Forms to fill\n- https://cnam.fr/form.pdf")).toEqual([
      { text: "Forms to fill", children: [{ text: "https://cnam.fr/form.pdf", url: "https://cnam.fr/form.pdf" }] },
    ]);
  });

  it("keeps brackets that belong to the link", () => {
    expect(parseChecklistText("Read https://en.wikipedia.org/wiki/Foo_(bar) first")).toEqual([
      { text: "Read first", url: "https://en.wikipedia.org/wiki/Foo_(bar)" },
    ]);
    expect(parseChecklistText("Read the page (see https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
      { text: "Read the page (see)", url: "https://en.wikipedia.org/wiki/Foo_(bar)" },
    ]);
  });

  it("only tidies the text around the link it removed", () => {
    expect(parseChecklistText("NSY103 · Linux : principes | https://example.com/nsy103.pdf")).toEqual([
      { text: "NSY103 · Linux : principes", url: "https://example.com/nsy103.pdf" },
    ]);
    expect(parseChecklistText("Pay the fee https://example.com/pay , then keep the receipt")).toEqual([
      { text: "Pay the fee, then keep the receipt", url: "https://example.com/pay" },
    ]);
  });

  it("reads the link wherever it sits between notes", () => {
    expect(parseChecklistText("Convention | https://example.com/c.pdf | signed by the company")).toEqual([
      { text: "Convention", note: "signed by the company", url: "https://example.com/c.pdf" },
    ]);
  });

  it("ignores non-http links", () => {
    expect(parseChecklistText("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)" }]);
  });

  it("keeps a sub-item with no parent as a normal item", () => {
    expect(parseChecklistText("- DELF B2")).toEqual([{ text: "DELF B2" }]);
  });

  it("keeps Arabic and French text intact", () => {
    expect(parseChecklistText("Mémoire\n- اطبع هويتك بالفرنسية")).toEqual([
      { text: "Mémoire", children: [{ text: "اطبع هويتك بالفرنسية" }] },
    ]);
  });
});

describe("formatChecklistItems", () => {
  it("round-trips with parseChecklistText", () => {
    const items = [
      { text: "DELF" },
      {
        text: "At least 18 credits among",
        children: [{ text: "NFP107 · SGBD", note: "6 credits", url: "https://example.com/nfp107.pdf" }],
      },
    ];
    const text = formatChecklistItems(items);
    expect(text).toBe("DELF\nAt least 18 credits among\n- NFP107 · SGBD | 6 credits | https://example.com/nfp107.pdf");
    expect(parseChecklistText(text)).toEqual(items);
  });

  it("round-trips a link-only item and French spacing", () => {
    const items = [
      { text: "https://cnam.fr/form.pdf", url: "https://cnam.fr/form.pdf" },
      { text: "NSY103 · Linux : principes", note: "Ouverture : 1st semester", url: "https://example.com/a_(b)" },
    ];
    const text = formatChecklistItems(items);
    expect(text).toBe("https://cnam.fr/form.pdf\nNSY103 · Linux : principes | Ouverture : 1st semester | https://example.com/a_(b)");
    expect(parseChecklistText(text)).toEqual(items);
  });

  it("handles no items", () => {
    expect(formatChecklistItems(undefined)).toBe("");
  });
});

describe("describeItems", () => {
  it("counts items and sub-items", () => {
    expect(describeItems([{ text: "a" }])).toBe("1 item");
    expect(describeItems([{ text: "a", children: [{ text: "b" }, { text: "c" }] }, { text: "d" }])).toBe(
      "2 items, 2 sub-items",
    );
  });
});

describe("sitePath", () => {
  it("opens Info Links pages in place", () => {
    expect(sitePath("https://infolinks.app/?q=DELF%20B2", "localhost:8080")).toBe("/?q=DELF%20B2");
    expect(sitePath("https://www.infolinks.app/checklists", "localhost:8080")).toBe("/checklists");
    expect(sitePath("http://localhost:8080/about", "localhost:8080")).toBe("/about");
  });

  it("leaves other sites to the usual confirmation", () => {
    expect(sitePath("https://infolinks.app.evil.com/x", "infolinks.app")).toBe("");
    expect(sitePath("https://drive.google.com/x", "infolinks.app")).toBe("");
    expect(sitePath("javascript:alert(1)", "infolinks.app")).toBe("");
    expect(sitePath("not a url", "infolinks.app")).toBe("");
  });
});
