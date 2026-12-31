import { describe, it, expect, beforeEach } from "vitest";
import { encodeContributionNote, report, reportProblem, resetReport, feedback, feedbackProblem } from "./forms.js";
import { parseItems, tickKey } from "./checklists.js";
import { safeUrl, whatsappHref } from "../ui/links.js";
import { state } from "../core/state.js";
import { validateIdentity } from "../core/session.js";

describe("contribution note", () => {
  it("uses the format the admin panel already parses", () => {
    expect(encodeContributionNote({ platform: "drive", content: ["td", "exams"], note: " mail l jem3a " })).toBe(
      "[Type:drive] [Content:td,exams] mail l jem3a",
    );
    expect(encodeContributionNote({ platform: "telegram", content: [], note: "" })).toBe("[Type:telegram]");
  });
});

describe("checklist text", () => {
  it("reads items, sub-items and notes", () => {
    expect(parseItems("DELF B1\nAt least 18 credits among\n- NSY103 | 6 credits\n\n  NFP121")).toEqual([
      { text: "DELF B1" },
      { text: "At least 18 credits among", children: [{ text: "NSY103", note: "6 credits" }, { text: "NFP121" }] },
    ]);
  });

  it("ticks a sub-item separately from the same text elsewhere", () => {
    expect(tickKey({ text: "x" }, { text: "A" })).not.toBe(tickKey({ text: "x" }, { text: "B" }));
  });
});

describe("links", () => {
  it("only lets http(s) through", () => {
    expect(safeUrl("https://t.me/x")).toBe("https://t.me/x");
    expect(safeUrl("javascript:alert(1)")).toBe("");
    expect(safeUrl("data:text/html,hi")).toBe("");
    expect(safeUrl("not a url")).toBe("");
  });
});

describe("sign-in form", () => {
  it("needs both names and a number from 1 to 100", () => {
    expect(validateIdentity({ first_name: "Rana", last_name: "K", number: "42" })).toBe("");
    expect(validateIdentity({ first_name: " ", last_name: "K", number: "42" })).toBe("name");
    expect(validateIdentity({ first_name: "Rana", last_name: "K", number: "101" })).toBe("number");
    expect(validateIdentity({ first_name: "Rana", last_name: "K", number: "4.5" })).toBe("number");
  });
});

describe("leaving confirmation", async () => {
  const { platformOf } = await import("../ui/links.js");
  it("names the platform from where the address really goes", () => {
    expect(platformOf("https://t.me/+abc")).toBe("Telegram");
    expect(platformOf("https://drive.google.com/drive/folders/x")).toBe("Google Drive");
    expect(platformOf("https://classroom.google.com/c/x")).toBe("Google Classroom");
    expect(platformOf("https://drive.google.com.evil.example/x")).toBe("drive.google.com.evil.example");
    expect(platformOf("https://wa.me/96171123456")).toBe("WhatsApp");
  });
});

describe("whatsapp links", () => {
  it("turns a phone number into a wa.me address", () => {
    expect(whatsappHref("+961 71 123 456")).toBe("https://wa.me/96171123456");
    expect(whatsappHref("https://wa.me/96171123456")).toBe("https://wa.me/96171123456");
    expect(whatsappHref("")).toBe("");
  });
});

describe("report and feedback forms", () => {
  const course = {
    id: 12,
    code: "NFA008",
    name: "Bases de données",
    links: [{ id: 4, url: "https://t.me/nfa008", label: "Groupe" }],
  };

  beforeEach(() => {
    state.catalog = { courseById: new Map([[12, course]]) };
    Object.assign(report, { mode: "report", courseId: "12", linkId: "", description: "", url: "" });
    Object.assign(feedback, { category: "", rating: 0, message: "" });
  });

  it("refuses a report that does not name one link", () => {
    report.description = "the group is full";
    expect(reportProblem()).toBe("form.error.link");
    report.linkId = "4";
    expect(reportProblem()).toBe("");
  });

  it("clears the report form after a successful send", () => {
    Object.assign(report, {
      programId: "1",
      yearId: "2",
      semesterId: "3",
      courseId: "12",
      linkId: "4",
      description: "the group is full",
      url: "https://t.me/nfa008",
      platform: "drive",
      content: ["td"],
      note: "mail l jem3a",
      sending: true,
    });
    resetReport();
    expect(report).toMatchObject({
      programId: "",
      yearId: "",
      semesterId: "",
      courseId: "",
      linkId: "",
      description: "",
      url: "",
      platform: "telegram",
      content: [],
      note: "",
      sending: false,
    });
  });

  it("asks what Other feedback is about", () => {
    feedback.category = "other";
    feedback.rating = 4;
    expect(feedbackProblem()).toBe("feedback.error.other");
    feedback.message = "the search is hard to find";
    expect(feedbackProblem()).toBe("");
  });
});

describe("focus after a re-render", async () => {
  const { focusKey } = await import("../ui/focus.js");
  it("finds the twin of a radio, a star and a language button", () => {
    document.body.innerHTML = `<input type="radio" name="category" value="ui/ux"><button data-action="star" data-course="12"></button><button data-action="set-lang" data-lang="fr"></button>`;
    const [radio, star, lang] = document.body.children;
    expect(document.querySelector(focusKey(radio))).toBe(radio);
    expect(document.querySelector(focusKey(star))).toBe(star);
    expect(document.querySelector(focusKey(lang))).toBe(lang);
    expect(focusKey(document.body)).toBe(null);
  });
});
