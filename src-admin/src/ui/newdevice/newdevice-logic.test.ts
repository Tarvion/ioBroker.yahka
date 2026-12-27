import { describe, expect, it } from "vitest";
import type { IProposal } from "@yahka/autoconfig";
import { newCamera, newDevice } from "./createItem";
import { pathKey } from "./FolderSelect";
import { defaultDeviceName, folderChoices, foldersOf } from "./newDeviceValues";

describe("folders of the New device modal", () => {
    const folders = foldersOf([{ groupString: "EG/Bad" }, { groupString: "OG" }, {}]);

    it("lists every folder with its depth", () => {
        expect(folders.map(f => [f.path.join("/"), f.depth])).toEqual([
            ["EG", 0],
            ["EG/Bad", 1],
            ["OG", 0],
        ]);
    });

    it("adds the current folder when no item is in it", () => {
        expect(folderChoices(folders, pathKey([]))).toBe(folders);
        expect(folderChoices(folders, pathKey(["OG"]))).toBe(folders);
        expect(folderChoices(folders, pathKey(["KG", "Keller"])).slice(-1)).toEqual([
            { path: ["KG", "Keller"], depth: 0, label: "KG › Keller" },
        ]);
    });
});

describe("the new item", () => {
    it("is named after the proposal, else after the kind", () => {
        expect(defaultDeviceName(false, undefined, { name: "Lamp" } as IProposal)).toBe("Lamp");
        expect(defaultDeviceName(false, undefined, undefined)).not.toBe(defaultDeviceName(true, undefined, undefined));
    });

    it("a camera is appended, with a group only in a folder", () => {
        const items = [{ name: "a" }];
        const hapUuidSeed = expect.stringMatching(/^Camera:[0-9a-f]{8}$/);
        const inFolder = newCamera(items, { source: "s" }, "b", "EG");
        expect(inFolder).toEqual({
            ok: true,
            items: [items[0], { source: "s", name: "b", groupString: "EG", hapUuidSeed }],
            created: { source: "s", name: "b", groupString: "EG", hapUuidSeed },
        });
        expect(newCamera(items, {}, "b", "")).toMatchObject({ created: { name: "b" } });
        expect(items).toHaveLength(1);
    });

    it("an empty device is appended to the devices of the full config", () => {
        const data = { bridge: { ident: "b", devices: [] as unknown[] } };
        const result = newDevice(data, "Lamp", "", undefined, undefined);
        expect(result.ok && result.items).toEqual([result.ok && result.created]);
        expect(data.bridge.devices).toHaveLength(0);
    });
});
