import { describe, expect, it } from "vitest";
import { cameraEnabled, folderSiblings } from "./entityItems";

describe("items of the devices and cameras tabs", () => {
    it("only items of the same folder are siblings, whatever the case", () => {
        const items = [{ groupString: "EG" }, { groupString: "eg" }, { groupString: "OG" }, {}];
        expect(folderSiblings(items, items[0])).toEqual([items[1]]);
        expect(folderSiblings(items, items[3])).toEqual([]);
    });

    it("a camera without the flag is disabled", () => {
        expect(cameraEnabled({})).toBe(false);
        expect(cameraEnabled({ enabled: true })).toBe(true);
    });
});
