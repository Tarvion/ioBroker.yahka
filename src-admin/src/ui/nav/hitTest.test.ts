import { describe, expect, it } from "vitest";
import { targetAt, type IHitRow } from "./hitTest";

const stack = (kinds: Array<"folder" | "item">, top = 0, height = 32): IHitRow[] =>
    kinds.map((kind, i) => ({ id: `r${i}`, kind, top: top + i * height, bottom: top + (i + 1) * height }));

describe("targetAt", () => {
    const rows = stack(["folder", "item", "item", "folder"]);

    it("an item row: upper half before, lower half after, top and bottom edge included correctly", () => {
        expect(targetAt(rows, 32)).toEqual({ id: "r1", kind: "item", zone: "before" });
        expect(targetAt(rows, 47)).toEqual({ id: "r1", kind: "item", zone: "before" });
        expect(targetAt(rows, 48)).toEqual({ id: "r1", kind: "item", zone: "after" });
        expect(targetAt(rows, 63.9)).toEqual({ id: "r1", kind: "item", zone: "after" });
    });

    it("the boundary belongs to the lower row (no overlap)", () => {
        expect(targetAt(rows, 64)?.id).toBe("r2");
    });

    it("a folder row is inside as a whole", () => {
        for (const y of [0, 16, 31]) {
            expect(targetAt(rows, y)).toEqual({ id: "r0", kind: "folder", zone: "inside" });
        }
    });

    it("between rows (a gap) and outside the rows: no target", () => {
        const gap: IHitRow[] = [
            { id: "a", kind: "item", top: 0, bottom: 30 },
            { id: "b", kind: "item", top: 40, bottom: 70 },
        ];
        expect(targetAt(gap, 35)).toBeUndefined();
        expect(targetAt(rows, -1)).toBeUndefined();
        expect(targetAt(rows, 128)).toBeUndefined();
        expect(targetAt(rows, 400)).toBeUndefined();
        expect(targetAt([], 10)).toBeUndefined();
    });

    it("a scrolled list: the rects are viewport coordinates, the row under the pointer wins", () => {
        // scrolled by 50px and the whole box 100px below the page top
        const scrolled = stack(["folder", "item", "item", "item"], 100 - 50);
        expect(targetAt(scrolled, 60)?.id).toBe("r0");
        expect(targetAt(scrolled, 100)?.id).toBe("r1");
        expect(targetAt(scrolled, 49)).toBeUndefined();
    });

    it("after a resize (rows of another height): uses the new rects, not old ones", () => {
        const before = stack(["item", "item", "item"], 0, 32);
        const after = stack(["item", "item", "item"], 0, 24);
        expect(targetAt(before, 60)?.id).toBe("r1");
        expect(targetAt(after, 60)?.id).toBe("r2");
    });

    it("regression: the pointer far below a row never selects that row", () => {
        // a row at 100-132: the pointer at 400 (or 40px below it) must not be reported on it
        const one = stack(["folder", "item"], 100);
        expect(targetAt(one, 172)).toBeUndefined();
        expect(targetAt(one, 400)).toBeUndefined();
    });
});
