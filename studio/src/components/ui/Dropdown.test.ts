import { describe, expect, it } from "vitest";
import { optionLabel } from "./Dropdown";

describe("dropdown option metadata", () => {
  it("retains metadata in the accessible canonical option label", () => {
    expect(optionLabel({ label: "model.gguf", value: "model", badge: "Q4" })).toBe("model.gguf · Q4");
  });
  it("keeps ordinary option labels unchanged", () => {
    expect(optionLabel({ label: "Use", value: "use" })).toBe("Use");
  });
});
