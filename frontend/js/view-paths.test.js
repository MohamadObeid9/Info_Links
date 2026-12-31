import { describe, it, expect } from "vitest";
import { pathView, viewPath } from "./view-paths.js";

describe("view paths", () => {
  it("keeps root paths unchanged", () => {
    expect(pathView("/")).toBe("home");
    expect(pathView("/about")).toBe("about");
    expect(viewPath("home", "/about")).toBe("/");
    expect(viewPath("feedback", "/")).toBe("/feedback");
  });

  it("stays under /old", () => {
    expect(pathView("/old")).toBe("home");
    expect(pathView("/old/")).toBe("home");
    expect(pathView("/old/about")).toBe("about");
    expect(viewPath("home", "/old/about")).toBe("/old");
    expect(viewPath("feedback", "/old")).toBe("/old/feedback");
  });
});
