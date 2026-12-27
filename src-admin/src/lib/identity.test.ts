import { afterEach, describe, expect, it, vi } from "vitest";
import { PIN_PATTERN } from "@yahka/shared-config";
import { advertiserPatch } from "./advertiser";
import {
    duplicateNode,
    NoSecureRandomError,
    freshUsername,
    newCamera,
    ownDevicePatch,
    uniqueCopyName,
} from "./identity";
import { fixture, seededRng } from "../../test/helpers";

const MAC = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;
const SEED = /^Yahka-0:[0-9a-f]{8}$/;

/** the seed of 4 bytes of value `n` */
const seedOf = (n: number): string => `Yahka-0:${n.toString(16).padStart(2, "0").repeat(4)}`;

describe("uniqueCopyName", () => {
    it('adds "copy", then a counter', () => {
        expect(uniqueCopyName("Lampe", [])).toBe("Lampe copy");
        expect(uniqueCopyName("Lampe", ["Lampe copy"])).toBe("Lampe copy 2");
        expect(uniqueCopyName("Lampe", ["Lampe copy", "Lampe copy 2"])).toBe("Lampe copy 3");
    });
});

describe("duplicateNode", () => {
    const b = fixture("b-typical-bridge.v1.expected");
    const own = b.bridge!.devices.find(d => d.name === "Garagentor")!;
    const bridged = b.bridge!.devices.find(d => d.name === "Heizung Bad")!;
    const camera = fixture("c-camera.v1.expected").cameras![0];
    const usernames = [b.bridge!.username, own.username!, camera.username];
    const names = ["Garagentor", "Heizung Bad", "Haustür Kamera", "Yahka-0"];

    it("own device: new username, port 0, unique name, rest unchanged, source untouched", () => {
        const before = structuredClone(own);
        const copy = duplicateNode(own, { ident: "Yahka-0", names, usernames }, seededRng(7));
        expect(copy.name).toBe("Garagentor copy");
        expect(copy.username).toMatch(MAC);
        expect(usernames.map(u => u.toLowerCase())).not.toContain(copy.username.toLowerCase());
        expect(copy.port).toBe(0);
        expect(copy.pincode).toBe(own.pincode);
        expect(copy.services).toEqual(own.services);
        expect(own).toEqual(before);
    });

    it("camera: new username, own HomeKit ID, port 0", () => {
        const withPort = { ...camera, port: 51900, hapUuidSeed: ":old" };
        const copy = duplicateNode(withPort, { ident: "Yahka-0", names, usernames }, seededRng(3));
        expect(copy.username).not.toBe(camera.username);
        expect(copy.username).toMatch(MAC);
        expect(copy.hapUuidSeed).toMatch(/^Camera:[0-9a-f]{8}$/);
        expect(copy.port).toBe(0);
        expect(copy.name).toBe("Haustür Kamera copy");
        expect(copy.ffmpegCommandLine).toEqual(camera.ffmpegCommandLine);
    });

    it("bridged device: no username/port invented, a NEW random hapUuidSeed", () => {
        const pinned = { ...bridged, hapUuidSeed: "Yahka-0:Heizung Bad" };
        const copy = duplicateNode(pinned, { ident: "Yahka-0", names, usernames }, seededRng(1));
        expect(copy.hapUuidSeed).toMatch(SEED);
        expect(pinned.hapUuidSeed).toBe("Yahka-0:Heizung Bad");
        expect("username" in copy).toBe(false);
        expect("port" in copy).toBe(false);
    });

    it('second copy gets "copy 2"; a nameless source stays nameless', () => {
        const copy2 = duplicateNode(
            bridged,
            { ident: "Yahka-0", names: [...names, "Heizung Bad copy"], usernames },
            seededRng(1),
        );
        expect(copy2.name).toBe("Heizung Bad copy 2");
        const nameless = duplicateNode({ services: [] }, { ident: "Yahka-0", names, usernames });
        expect("name" in nameless).toBe(false);
    });
});

describe("the random identity of a copy", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
    const source = { configType: "customdevice", name: "Licht", services: [] };
    const context = { ident: "Yahka-0", names: ["Licht"], usernames: [] };
    const counting = (): ((length: number) => Uint8Array) => {
        let calls = 0;
        return length => new Uint8Array(length).fill(++calls);
    };

    it("every copy gets its own, never one that is in use; drawn once per copy", () => {
        const random = vi.fn(counting());
        const copy = duplicateNode(source, { ...context, seeds: [seedOf(1)] }, seededRng(1), random);
        expect(copy.hapUuidSeed).toBe(seedOf(2));
        expect(random).toHaveBeenCalledTimes(2);
        expect("hapUuidSeed" in source).toBe(false);
    });

    it("own-published devices and cameras get one too", () => {
        const own = duplicateNode({ ...source, publishAsOwnDevice: true }, context, seededRng(1));
        expect(own.hapUuidSeed).toMatch(SEED);
        const camera = duplicateNode({ configType: "ipcamera", name: "Cam" }, context, seededRng(1));
        expect(camera.hapUuidSeed).toMatch(/^Camera:[0-9a-f]{8}$/);
    });

    it("uses crypto.getRandomValues (no randomUUID, no Math.random)", () => {
        const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(7));
        vi.stubGlobal("crypto", { getRandomValues });
        const math = vi.spyOn(Math, "random");
        const copy = duplicateNode(source, context);
        expect(copy.hapUuidSeed).toBe(seedOf(7));
        expect(math).not.toHaveBeenCalled();
    });

    it("fails without getRandomValues instead of falling back", () => {
        vi.stubGlobal("crypto", {});
        const math = vi.spyOn(Math, "random");
        expect(() => duplicateNode(source, context)).toThrow(NoSecureRandomError);
        expect(math).not.toHaveBeenCalled();
    });
});

describe("new nodes", () => {
    it("a new camera has a fresh username, a valid PIN and dual-written advertiser flags", () => {
        const cam = newCamera(3, ["aa:bb:cc:dd:ee:01"], seededRng(5));
        expect(cam.username).toMatch(MAC);
        expect(PIN_PATTERN.test(cam.pincode)).toBe(true);
        expect(cam.port).toBe(0);
        expect(cam).toMatchObject(advertiserPatch("ciao"));
        expect(cam.ffmpegCommandLine.stream.length).toBeGreaterThan(5);
    });
    it("freshUsername avoids used ones and ownDevicePatch only fills what is missing", () => {
        const rng = seededRng(9);
        const first = freshUsername([], rng);
        expect(freshUsername([first], seededRng(9))).not.toBe(first);
        const patch = ownDevicePatch({ username: "aa:bb:cc:dd:ee:01" }, [], seededRng(1));
        expect("username" in patch).toBe(false);
        expect(patch.port).toBe(0);
        expect(patch.advertiser).toBe("ciao");
    });
});
