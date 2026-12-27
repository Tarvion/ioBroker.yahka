import { describe, expect, it } from "vitest";
import { propertyLabel, propertyTip } from "./propertyTexts";

describe("names of characteristic properties", () => {
    it("uses the text of a known property, else the words of its name", () => {
        expect(propertyLabel("someNew_thing")).toBe("Some New Thing");
        expect(propertyTip("someNew_thing")).toBe(propertyTip("anotherOne"));
        expect(propertyTip("minValue")).not.toBe(propertyTip("anotherOne"));
    });
});
