import { describe, expect, it } from "vitest";
import { isLang, pick, readLang } from "./language";

describe("choosing a language", () => {
  it("keeps what this browser was switched to before", () => {
    expect(readLang("en", ["ko-KR"])).toBe("en");
    expect(readLang("ko", ["en-US"])).toBe("ko");
  });

  it("follows the browser when nothing was switched, and lands on Korean", () => {
    expect(readLang(null, ["ko-KR", "en-US"])).toBe("ko");
    expect(readLang(null, ["ko"])).toBe("ko");
    expect(readLang(null, ["en-GB"])).toBe("en");
    // Anything else is served English: of the two, the likelier to be read.
    expect(readLang(null, ["fr-FR", "ko"])).toBe("en");
    expect(readLang(null, [])).toBe("ko");
    expect(readLang("ZZ", [])).toBe("ko");
  });

  it("knows a language it speaks from one it does not", () => {
    expect(isLang("ko")).toBe(true);
    expect(isLang("en")).toBe(true);
    for (const nonsense of ["jp", "", null, 7, ["ko"]]) expect(isLang(nonsense)).toBe(false);
    expect(pick({ ko: "돌멩이", en: "rock" }, "en")).toBe("rock");
    expect(pick({ ko: "돌멩이", en: "rock" }, "ko")).toBe("돌멩이");
  });
});
