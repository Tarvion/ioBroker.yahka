import { describe, expect, it } from "vitest";
import { KeyRegistry } from "./keys";
import { updateManyByKey } from "./tree";
import { writeAttr } from "./native";

describe("updateManyByKey", () => {
    const make = () => [
        { name: "A", groupString: "x", ident: 1 },
        { name: "B", ident: 2 },
        { name: "C", ident: 3 },
    ];

    it("patches several items in one list, keeps keys, order and untouched identity", () => {
        const r = new KeyRegistry();
        const items = make();
        const keys = r.sync(items);
        const next = updateManyByKey(r, items, [
            { key: keys[0], patch: { groupString: "y/z" } },
            { key: keys[2], patch: { treeOrder: 5 } },
        ]);
        expect(next.map(i => i.name)).toEqual(["A", "B", "C"]);
        expect(next[0]).toEqual({ name: "A", groupString: "y/z", ident: 1 });
        expect(next[1]).toBe(items[1]);
        expect(next[2]).toEqual({ name: "C", ident: 3, treeOrder: 5 });
        expect(r.sync(next)).toEqual(keys);
        expect(items[0].groupString).toBe("x");
    });

    it("ignores unknown keys, merges patches of one key and removes fields set to undefined", () => {
        const r = new KeyRegistry();
        const items = make();
        const keys = r.sync(items);
        const next = updateManyByKey(r, items, [
            { key: "nope", patch: { treeOrder: 1 } },
            { key: keys[0], patch: { treeOrder: 1 } },
            { key: keys[0], patch: { groupString: undefined } },
        ]);
        expect(next[0]).toEqual({ name: "A", ident: 1, treeOrder: 1 });
        expect(next[1]).toBe(items[1]);
    });

    it("goes into one full-native write that keeps everything else", () => {
        const r = new KeyRegistry();
        const native = { configVersion: 1, other: { a: 1 }, bridge: { name: "Br", devices: make() }, cameras: [] };
        const keys = r.sync(native.bridge.devices);
        const devices = updateManyByKey(r, native.bridge.devices, [
            { key: keys[1], patch: { groupString: "g", treeOrder: 10 } },
        ]);
        const written = writeAttr(native, "bridge.devices", devices);
        expect(written.other).toBe(native.other);
        expect(written.bridge.name).toBe("Br");
        expect(written.cameras).toBe(native.cameras);
        expect(written.bridge.devices[1]).toEqual({ name: "B", ident: 2, groupString: "g", treeOrder: 10 });
    });
});
