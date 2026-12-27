import { describe, it } from "mocha";
import { expect } from "chai";
import {
    CURRENT_CONFIG_VERSION,
    deriveLegacyAdvertiser,
    detectFreshInstall,
    generatePincode,
    generateUsername,
    getConfigVersion,
    initializeFreshInstall,
    isDisallowedPin,
    isFutureConfig,
    migrateNative,
    REMOVED_SERVICE_TYPES,
    resolveAdvertiser,
    toLegacyFlags,
    validateNative,
} from ".";
import { migration0001 } from "./migrations/0001-config-v0-to-v1";
import * as fs from "node:fs";
import { join } from "node:path";
import { deepFreeze, loadFixture, repoRoot } from "../../../test/helpers/helpers";

const fixtures = ["a-fresh", "b-typical-bridge", "c-camera", "d-legacy-edge"];

describe("config migration v0 -> v1", () => {
    for (const name of fixtures) {
        describe(name, () => {
            const fresh = name === "a-fresh";

            it("migrates to the expected v1 output", () => {
                const out = migrateNative(loadFixture(name), { isFreshInstall: fresh });
                expect(out.native).to.deep.equal(loadFixture(name, "v1.expected"));
                expect(out.from).to.equal(0);
                expect(out.to).to.equal(CURRENT_CONFIG_VERSION);
                expect(out.changed).to.equal(true);
            });

            it("is idempotent: migrate(migrate(x)) == migrate(x)", () => {
                const once = migrateNative(loadFixture(name), { isFreshInstall: fresh });
                const twice = migrateNative(once.native, { isFreshInstall: fresh });
                expect(twice.changed).to.equal(false);
                expect(twice.native).to.deep.equal(once.native);
            });

            it("does not mutate a deep-frozen input", () => {
                const input = deepFreeze(loadFixture(name));
                const copy = JSON.parse(JSON.stringify(input));
                const out = migrateNative(input, { isFreshInstall: fresh });
                expect(input).to.deep.equal(copy);
                expect(out.native).to.not.equal(input);
            });
        });
    }

    it("step 0001 is idempotent when called directly on its own output, and keeps/reserves existing seeds", () => {
        const ctx = { isFreshInstall: false };
        const once = migration0001.migrate(loadFixture("d-legacy-edge"), ctx).native;
        expect(migration0001.migrate(once, ctx).native).to.deep.equal(once);
        // a device enabled later gets a seed that cannot collide with an existing pinned one
        const v: any = loadFixture("d-legacy-edge");
        v.bridge.devices[0].hapUuidSeed = "Yahka-0:Lampe";
        const out = migration0001.migrate(v, ctx).native;
        expect(out.bridge!.devices.map((d: any) => d.hapUuidSeed)).to.deep.equal([
            "Yahka-0:Lampe",
            "Yahka-0:Lampe_1",
            undefined,
            undefined,
        ]);
        const w: any = loadFixture("d-legacy-edge");
        w.bridge.devices[1].hapUuidSeed = "Yahka-0:Lampe";
        expect(migration0001.migrate(w, ctx).native.bridge!.devices.map((d: any) => d.hapUuidSeed)).to.deep.equal([
            "Yahka-0:Lampe_1",
            "Yahka-0:Lampe",
            undefined,
            undefined,
        ]);
    });

    it("never touches name, ident, username, pincode, port, interface, enabled or array order", () => {
        for (const name of ["b-typical-bridge", "c-camera", "d-legacy-edge"]) {
            const v0 = loadFixture(name);
            const v1 = migrateNative(v0, { isFreshInstall: false }).native;
            const keep = ["name", "ident", "username", "pincode", "port", "interface", "enabled", "category", "serial"];
            for (const key of keep) {
                expect((v1.bridge as unknown as Record<string, unknown>)[key], `bridge.${key}`).to.deep.equal(
                    v0.bridge[key],
                );
            }
            expect(
                v1.bridge!.devices.map((d: any) => [d.name, d.enabled, d.username, d.pincode, d.port]),
            ).to.deep.equal(v0.bridge.devices.map((d: any) => [d.name, d.enabled, d.username, d.pincode, d.port]));
            expect((v1.cameras ?? []).map((c: any) => [c.name, c.username, c.pincode])).to.deep.equal(
                (v0.cameras ?? []).map((c: any) => [c.name, c.username, c.pincode]),
            );
        }
    });

    it("preserves unknown keys and null values verbatim", () => {
        const v0 = loadFixture("d-legacy-edge");
        v0.somethingNew = { a: [1, 2] };
        v0.bridge.devices[1].extraKey = 42;
        const v1 = migrateNative(v0, { isFreshInstall: false }).native;
        expect(v1.somethingNew).to.deep.equal({ a: [1, 2] });
        expect((v1.bridge!.devices[1] as any).extraKey).to.equal(42);
        expect(v1.bridge!.devices[1].groupString).to.equal(null);
    });

    it("d: pins hapUuidSeed incl. the _n suffix on enabled bridged devices only", () => {
        const v1 = migrateNative(loadFixture("d-legacy-edge"), { isFreshInstall: false }).native;
        expect(v1.bridge!.devices.map((d: any) => d.hapUuidSeed)).to.deep.equal([
            "Yahka-0:Lampe",
            "Yahka-0:Lampe_1",
            undefined,
            undefined,
        ]);
    });

    it("cameras: the ident becomes a pinned seed with the same UUID, and the unused stream count goes", () => {
        const v0 = loadFixture("c-camera");
        const base = v0.cameras[0];
        const { ident: _ident, ...withoutIdent } = base;
        v0.cameras = [
            { ...base, ident: "", name: "A", numberOfStreams: 5 },
            { ...base, ident: "x", name: "B" },
            { ...withoutIdent, name: "C" },
            { ...base, name: "D", hapUuidSeed: "kept" },
        ];
        const cameras: any[] = migrateNative(v0, { isFreshInstall: false }).native.cameras!;
        // "undefined:C" is what 1.1.x generated the UUID from
        expect(cameras.map(c => c.hapUuidSeed)).to.deep.equal([":A", "x:B", "undefined:C", "kept"]);
        expect(cameras.some(c => "ident" in c || "numberOfStreams" in c)).to.equal(false);
    });

    it("does not pin seeds when bridge.ident is missing (the ident is never invented)", () => {
        const v0 = loadFixture("b-typical-bridge");
        delete v0.bridge.ident;
        const out = migrateNative(v0, { isFreshInstall: false });
        expect(out.native.bridge!.devices.some((d: any) => d.hapUuidSeed !== undefined)).to.equal(false);
        expect(out.native.bridge!.ident).to.equal(undefined);
    });

    it("d: renames the legacy conversion name and normalizes the flags of an own device with both flags set", () => {
        const v1 = migrateNative(loadFixture("d-legacy-edge"), { isFreshInstall: false }).native;
        const own: any = v1.bridge!.devices[3];
        expect(own.services[0].characteristics[0].conversionFunction).to.equal(
            "HomematicControlModeToHomekitHeatingCoolingState",
        );
        expect([own.useLegacyAdvertiser, own.useCiaoAdvertiser, own.advertiser]).to.deep.equal([false, true, "ciao"]);
    });

    it("future-version guard: configVersion > CURRENT is detected and returned untouched", () => {
        const future: any = { configVersion: CURRENT_CONFIG_VERSION + 1, bridge: { devices: [] } };
        expect(isFutureConfig(future)).to.equal(true);
        const out = migrateNative(future, { isFreshInstall: false });
        expect(out.changed).to.equal(false);
        expect(out.native).to.equal(future);
        expect(isFutureConfig(loadFixture("b-typical-bridge"))).to.equal(false);
        expect(getConfigVersion({ configVersion: "x" as any })).to.equal(0);
    });

    it("detects a fresh install only for the io-package default", () => {
        expect(detectFreshInstall(loadFixture("a-fresh"))).to.equal(true);
        expect(detectFreshInstall(loadFixture("b-typical-bridge"))).to.equal(false);
        expect(
            detectFreshInstall({ firstTimeInitialized: false, bridge: { username: "aa:bb:cc:dd:ee:ff" } as any }),
        ).to.equal(false);
    });

    it("normalizes missing / malformed containers", () => {
        const out = migrateNative({ bridge: { devices: "oops" as any } as any }, { isFreshInstall: false }).native;
        expect(out.bridge!.devices).to.deep.equal([]);
        expect(out.cameras).to.deep.equal([]);
        const out2 = migrateNative({}, { isFreshInstall: true }).native;
        expect(out2.bridge!.devices).to.deep.equal([]);
    });
});

describe("advertiser (shared)", () => {
    it("deriveLegacyAdvertiser equals the 1.1.6 runtime logic", () => {
        expect(deriveLegacyAdvertiser({})).to.equal("avahi");
        expect(deriveLegacyAdvertiser({ useLegacyAdvertiser: true })).to.equal("bonjour");
        expect(deriveLegacyAdvertiser({ useCiaoAdvertiser: true })).to.equal("ciao");
        expect(deriveLegacyAdvertiser({ useCiaoAdvertiser: true, useLegacyAdvertiser: true })).to.equal("ciao");
    });

    it("toLegacyFlags table", () => {
        expect(toLegacyFlags("ciao")).to.deep.equal({ useCiaoAdvertiser: true, useLegacyAdvertiser: false });
        expect(toLegacyFlags("bonjour")).to.deep.equal({ useCiaoAdvertiser: false, useLegacyAdvertiser: true });
        expect(toLegacyFlags("avahi")).to.deep.equal({ useCiaoAdvertiser: false, useLegacyAdvertiser: false });
        expect(toLegacyFlags("resolved")).to.deep.equal({ useCiaoAdvertiser: false, useLegacyAdvertiser: false });
    });

    it("read rule: the enum wins only when the flags agree, otherwise the flags win (downgrade/edit/re-upgrade)", () => {
        expect(
            resolveAdvertiser({ advertiser: "ciao", useCiaoAdvertiser: true, useLegacyAdvertiser: false }),
        ).to.deep.equal({ kind: "ciao", flagsOverrideAdvertiser: false });
        expect(
            resolveAdvertiser({ advertiser: "resolved", useCiaoAdvertiser: false, useLegacyAdvertiser: false }).kind,
        ).to.equal("resolved");
        // a 1.1.6 user switched the flag to bonjour while the enum still says ciao
        expect(
            resolveAdvertiser({ advertiser: "ciao", useCiaoAdvertiser: false, useLegacyAdvertiser: true }),
        ).to.deep.equal({ kind: "bonjour", flagsOverrideAdvertiser: true });
        // absent or invalid enum: legacy derivation
        expect(resolveAdvertiser({ useLegacyAdvertiser: true })).to.deep.equal({
            kind: "bonjour",
            flagsOverrideAdvertiser: false,
        });
        expect(resolveAdvertiser({ advertiser: "nope", useCiaoAdvertiser: true }).kind).to.equal("ciao");
        expect(resolveAdvertiser(undefined).kind).to.equal("avahi");
    });

    it("existing installs keep their behavior through migration, new installs default to ciao", () => {
        const legacyFlags: Array<[boolean | undefined, boolean | undefined]> = [
            [undefined, undefined],
            [false, false],
            [true, false],
            [false, true],
            [true, true],
        ];
        for (const [legacy, ciao] of legacyFlags) {
            const bridge: any = { ident: "I", devices: [] };
            if (legacy !== undefined) {
                bridge.useLegacyAdvertiser = legacy;
            }
            if (ciao !== undefined) {
                bridge.useCiaoAdvertiser = ciao;
            }
            const before = deriveLegacyAdvertiser(bridge);
            const existing = migrateNative(
                { firstTimeInitialized: true, bridge: JSON.parse(JSON.stringify(bridge)) },
                { isFreshInstall: false },
            ).native.bridge;
            expect(existing!.advertiser).to.equal(before);
            expect(resolveAdvertiser(existing)).to.deep.equal({ kind: before, flagsOverrideAdvertiser: false });
            expect(deriveLegacyAdvertiser(existing)).to.equal(before); // what 1.1.6 derives from the dual-written flags
        }
        const fresh = migrateNative(
            { firstTimeInitialized: false, bridge: { devices: [] } as any },
            { isFreshInstall: true },
        ).native;
        expect(fresh.bridge!.advertiser).to.equal("ciao");
        expect(deriveLegacyAdvertiser(fresh.bridge)).to.equal("ciao");
    });
});

describe("folder names in the device name", () => {
    const migrated = (bridge: object, isFreshInstall: boolean): any =>
        migrateNative({ bridge: { devices: [], ...bridge } } as any, { isFreshInstall }).native.bridge;

    it("are on for a new install only", () => {
        expect(migrated({}, true).folderNamesInHomeKit).to.equal(true);
        expect(migrated({ username: "aa:bb:cc:dd:ee:ff" }, false)).to.not.have.property("folderNamesInHomeKit");
    });

    it("a stored choice stays", () => {
        expect(migrated({ folderNamesInHomeKit: false }, true).folderNamesInHomeKit).to.equal(false);
    });

    it("are no default in io-package.json: an update would switch them on for existing instances", () => {
        const ioPackage = JSON.parse(fs.readFileSync(join(repoRoot, "io-package.json"), "utf8"));
        expect(ioPackage.native.bridge).to.not.have.property("folderNamesInHomeKit");
    });
});

describe("initializeFreshInstall", () => {
    const seeded = (seed: number) => {
        let s = seed;
        return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
    };

    it("fills only empty fields and gives a valid random PIN and a MAC", () => {
        const native: any = { firstTimeInitialized: false, bridge: { devices: [] } };
        expect(initializeFreshInstall(native, 4, seeded(1))).to.equal(true);
        expect(native.bridge).to.include({
            ident: "Yahka-4",
            name: "Yahka-4",
            serial: "Yahka-4",
            port: 0,
            verboseLogging: false,
        });
        expect(native.bridge.username).to.match(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/);
        expect(native.bridge.pincode).to.match(/^\d{3}-\d{2}-\d{3}$/);
        expect(native.firstTimeInitialized).to.equal(true);
    });

    it("never changes existing identity values", () => {
        const native: any = {
            firstTimeInitialized: false,
            bridge: {
                ident: "Mine",
                name: "My Bridge",
                serial: "S",
                username: "aa:bb:cc:dd:ee:01",
                pincode: "123-45-678",
                port: 51826,
                verboseLogging: true,
                devices: [],
            },
        };
        initializeFreshInstall(native, 0, seeded(2));
        expect(native.bridge).to.deep.equal({
            ident: "Mine",
            name: "My Bridge",
            serial: "S",
            username: "aa:bb:cc:dd:ee:01",
            pincode: "123-45-678",
            port: 51826,
            verboseLogging: true,
            devices: [],
        });
    });

    it("generated PINs are valid and never one of the HAP-disallowed trivial PINs", () => {
        const disallowed = [
            "000-00-000",
            "111-11-111",
            "222-22-222",
            "333-33-333",
            "444-44-444",
            "555-55-555",
            "666-66-666",
            "777-77-777",
            "888-88-888",
            "999-99-999",
            "123-45-678",
            "876-54-321",
        ];
        disallowed.forEach(p => expect(isDisallowedPin(p)).to.equal(true));
        const rng = seeded(7);
        for (let i = 0; i < 5000; i++) {
            const pin = generatePincode(rng);
            expect(pin).to.match(/^\d{3}-\d{2}-\d{3}$/);
            expect(disallowed).to.not.include(pin);
        }
        // degenerate RNGs map onto disallowed pins first: the result is still valid
        for (const constant of [0, 0.15, 0.5, 0.99]) {
            const pin = generatePincode(() => constant);
            expect(pin).to.match(/^\d{3}-\d{2}-\d{3}$/);
            expect(disallowed).to.not.include(pin);
        }
    });

    it("generateUsername keeps the 1.1.6 algorithm", () => {
        expect(generateUsername(() => 0)).to.equal("00:00:00:00:00:00");
        expect(generateUsername(() => 0.5)).to.equal("80:80:80:80:80:80");
        expect(generateUsername(() => 0.999)).to.equal("ff:ff:ff:ff:ff:ff");
    });
});

describe("validateNative", () => {
    const codes = (native: any) => validateNative(native).map(i => `${i.severity}:${i.code}`);

    it("fixtures b and c are clean, d reports duplicate names and the script conversion", () => {
        expect(codes(loadFixture("b-typical-bridge"))).to.deep.equal([]);
        expect(codes(loadFixture("c-camera"))).to.deep.equal([]);
        expect(codes(loadFixture("d-legacy-edge"))).to.deep.equal([
            "warn:duplicate-device-name",
            "info:script-conversion",
        ]);
    });

    it("reports a script conversion of the availability state, not another conversion", () => {
        const native: any = loadFixture("b-typical-bridge");
        native.bridge.devices[0].availableStateConversionFunction = "invert";
        expect(codes(native)).to.deep.equal([]);
        native.bridge.devices[0].availableStateConversionFunction = "script";
        expect(codes(native)).to.deep.equal(["info:script-conversion"]);
    });

    it("reports duplicate usernames, invalid MAC and PIN, missing names and a missing ident", () => {
        const native: any = loadFixture("b-typical-bridge");
        native.bridge.devices[4].username = native.bridge.username; // own device clashes with the bridge
        native.bridge.pincode = "12345678";
        native.bridge.devices[0].name = "";
        delete native.bridge.ident;
        native.cameras = [{ enabled: true, name: "c", username: "nope", pincode: "123-45-678" }];
        expect(codes(native).sort()).to.deep.equal([
            "error:bridge-ident-missing",
            "error:duplicate-username",
            "error:pincode-invalid",
            "error:username-invalid",
            "warn:device-name-missing",
        ]);
    });

    it("carries params and a target next to the unchanged English message", () => {
        const native: any = loadFixture("b-typical-bridge");
        native.bridge.devices[4].username = native.bridge.username;
        native.bridge.devices[0].name = "";
        native.bridge.pincode = "1";
        native.cameras = [{ enabled: true, name: "Cam", username: "nope", pincode: "123-45-678" }];
        const byCode = (code: string) => validateNative(native).filter(i => i.code === code);
        const dup = byCode("duplicate-username")[0];
        expect(dup.message).to.equal(`username ${native.bridge.username} is already used by bridge`);
        expect(dup.params).to.deep.equal({
            device: native.bridge.devices[4].name,
            username: native.bridge.username,
            other: native.bridge.name,
        });
        expect(dup.target).to.deep.equal({ list: "devices", index: 4, field: "username" });
        expect(byCode("pincode-invalid")[0].target).to.deep.equal({ list: "bridge", field: "pincode" });
        expect(byCode("pincode-invalid")[0].params).to.deep.equal({ device: native.bridge.name });
        const cam = byCode("username-invalid")[0];
        expect(cam.params).to.deep.equal({ device: "Cam", username: "nope" });
        expect(cam.target).to.deep.equal({ list: "cameras", index: 0, field: "username" });
        expect(byCode("device-name-missing")[0].params).to.deep.equal({ number: 1 });
        expect(byCode("device-name-missing")[0].target).to.deep.equal({ list: "devices", index: 0, field: "name" });
    });

    it("duplicate-device-name lists every involved index in target.related", () => {
        const [issue] = validateNative(loadFixture("d-legacy-edge")).filter(i => i.code === "duplicate-device-name");
        expect(issue.params).to.deep.include({ count: 2 });
        expect(issue.target!.list).to.equal("devices");
        expect(issue.target!.related).to.have.length(2);
        expect(issue.target!.index).to.equal(issue.target!.related![0]);
    });

    describe("new non-blocking checks", () => {
        const mk = (services: any[], extra: any = {}): any => ({
            bridge: {
                ident: "x",
                name: "B",
                username: "aa:bb:cc:dd:ee:01",
                pincode: "123-45-678",
                devices: [{ name: "Kitchen", enabled: true, services, ...extra }],
            },
        });
        const svc = (characteristics: any[], extra: any = {}) => ({
            name: "Light",
            type: "Lightbulb",
            subType: "",
            characteristics,
            ...extra,
        });
        const only = (native: any, code: string) => validateNative(native).filter(i => i.code === code);

        it("characteristic-state-missing: State* functions without a state id", () => {
            const native = mk([
                svc([
                    { name: "On", enabled: true, inOutFunction: "ioBroker.State", inOutParameters: "" },
                    {
                        name: "Brightness",
                        enabled: true,
                        inOutFunction: "ioBroker.State.Defered",
                        inOutParameters: "  ",
                    },
                    { name: "Hue", enabled: true, inOutFunction: "ioBroker.State.OnlyACK" },
                    { name: "Saturation", enabled: false, inOutFunction: "ioBroker.State", inOutParameters: "" },
                    { name: "Name", enabled: true, inOutFunction: "const", inOutParameters: "" },
                    {
                        name: "ColorTemperature",
                        enabled: true,
                        inOutFunction: "ioBroker.State",
                        inOutParameters: "a.0.b",
                    },
                ]),
            ]);
            const issues = only(native, "characteristic-state-missing");
            expect(issues.map(i => i.params!.characteristic)).to.deep.equal(["On", "Brightness", "Hue"]);
            expect(issues.every(i => i.severity === "warn")).to.equal(true);
            expect(issues[0].path).to.equal("bridge.devices[0].services[0].characteristics[0].inOutParameters");
            expect(issues[0].params).to.deep.equal({
                device: "Kitchen",
                service: "Light",
                characteristic: "On",
                function: "ioBroker.State",
            });
            expect(issues[0].target).to.deep.equal({
                list: "devices",
                index: 0,
                service: 0,
                characteristic: "On",
                field: "inOutParameters",
            });
        });

        it("multistate-read-missing: no usable read state or blank rows", () => {
            const native = mk([
                svc([
                    {
                        name: "On",
                        enabled: true,
                        inOutFunction: "ioBroker.MultiState",
                        inOutParameters: [{ readState: "" }],
                    },
                    {
                        name: "Brightness",
                        enabled: true,
                        inOutFunction: "ioBroker.MultiState",
                        inOutParameters: [{ readState: "a.0.b" }, { readState: "" }],
                    },
                    {
                        name: "Hue",
                        enabled: true,
                        inOutFunction: "ioBroker.MultiState",
                        inOutParameters: [{ readState: "a.0.b", writeState: "a.0.c" }],
                    },
                    {
                        name: "Saturation",
                        enabled: true,
                        inOutFunction: "ioBroker.MultiState",
                        inOutParameters: "a.0.s",
                    },
                ]),
            ]);
            const issues = only(native, "multistate-read-missing");
            expect(issues.map(i => [i.params!.characteristic, i.params!.usable, i.params!.blank])).to.deep.equal([
                ["On", 0, 1],
                ["Brightness", 1, 1],
            ]);
            expect(issues[0].target!.field).to.equal("inOutParameters");
        });

        it("scale-bounds-invalid: incomplete, non-numeric and zero ranges", () => {
            const ok = { "homekit.min": 0, "homekit.max": 100, "iobroker.min": 0, "iobroker.max": 254 };
            const native = mk([
                svc([
                    { name: "A", enabled: true, conversionFunction: "scaleInt", conversionParameters: ok },
                    {
                        name: "B",
                        enabled: true,
                        conversionFunction: "scaleFloat",
                        conversionParameters: { ...ok, "iobroker.max": undefined },
                    },
                    {
                        name: "C",
                        enabled: true,
                        conversionFunction: "scaleInt",
                        conversionParameters: { ...ok, "homekit.max": "abc" },
                    },
                    {
                        name: "D",
                        enabled: true,
                        conversionFunction: "scaleInt",
                        conversionParameters: { ...ok, "iobroker.max": 0 },
                    },
                    {
                        name: "E",
                        enabled: true,
                        conversionFunction: "scaleInt",
                        conversionParameters: { ...ok, "homekit.max": 0 },
                    },
                    { name: "F", enabled: true, conversionFunction: "scaleInt" },
                    { name: "G", enabled: true, conversionFunction: "hue" },
                ]),
            ]);
            const issues = only(native, "scale-bounds-invalid");
            expect(issues.map(i => [i.params!.characteristic, i.params!.reason, i.params!.key])).to.deep.equal([
                ["B", "incomplete", "iobroker.max"],
                ["C", "not-numeric", "homekit.max"],
                ["D", "zero-range", "iobroker"],
                ["E", "zero-range", "homekit"],
                ["F", "incomplete", ""],
            ]);
            expect(issues[0].target).to.deep.equal({
                list: "devices",
                index: 0,
                service: 0,
                characteristic: "B",
                field: "conversionParameters",
            });
        });

        it("scale-bounds-invalid: a limit stored as text counts as its number, as it does at runtime", () => {
            const bounds = (min: unknown, max: unknown): Record<string, unknown> => ({
                "homekit.min": min,
                "homekit.max": max,
                "iobroker.min": 0,
                "iobroker.max": 254,
            });
            const ch = (name: string, conversionParameters: unknown) => ({
                name,
                enabled: true,
                conversionFunction: "scaleInt",
                conversionParameters,
            });
            const native = mk([
                svc([
                    ch("A", bounds("0", "100")),
                    ch("B", bounds("5", "5")),
                    ch("C", bounds(5, " 5.0 ")),
                    ch("D", bounds("", "100")),
                    ch("E", bounds("0", "  ")),
                    ch("F", bounds("0", "Infinity")),
                    ch("G", bounds(null, "100")),
                ]),
            ]);
            const stored = JSON.stringify(native);
            const issues = only(native, "scale-bounds-invalid");
            expect(issues.map(i => [i.params!.characteristic, i.params!.reason, i.params!.key])).to.deep.equal([
                ["B", "zero-range", "homekit"],
                ["C", "zero-range", "homekit"],
                ["D", "not-numeric", "homekit.min"],
                ["E", "not-numeric", "homekit.max"],
                ["F", "not-numeric", "homekit.max"],
                ["G", "incomplete", "homekit.min"],
            ]);
            expect(JSON.stringify(native)).to.equal(stored);
        });

        const BASE = "HomeKit can only tell two services of the same type on one device apart by their subtype. Give '";
        it("service-subtype-missing: a repeated service type needs its own subType, except on the first service", () => {
            const native = mk([
                svc([], { name: "One", subType: "" }),
                svc([], { name: "Two", subType: "" }),
                svc([], { name: "Three", subType: "x" }),
                svc([], { name: "Other", type: "Switch" }),
                svc([], { name: "Off", enabled: false }),
            ]);
            const issues = only(native, "service-subtype-missing");
            expect(issues.map(i => i.target)).to.deep.equal([
                { list: "devices", index: 0, service: 1, field: "subType" },
            ]);
            expect(issues[0].severity).to.equal("error");
            expect(issues[0].params).to.deep.equal({
                device: "Kitchen",
                service: "Two",
                type: "Lightbulb",
                reason: "missing",
                subType: "",
            });
            expect(issues[0].message).to.equal(`device "Kitchen": ${BASE}Two' a unique subtype.`);
        });

        describe("service-subtype-missing grouping", () => {
            const flagged = (specs: Array<[string, any]>) => {
                const services = specs.map(([type, st], i) => {
                    const sv: any = svc([], { name: `S${i}`, type });
                    if (st === undefined) {
                        delete sv.subType;
                    } else {
                        sv.subType = st;
                    }
                    return sv;
                });
                return only(mk(services), "service-subtype-missing").map(
                    i => `${i.target?.service}:${i.params?.reason}`,
                );
            };
            const L = "Lightbulb";
            it("empty, duplicate and trimmed subTypes", () => {
                expect(
                    flagged([
                        [L, ""],
                        [L, ""],
                    ]),
                ).to.deep.equal(["1:missing"]);
                expect(
                    flagged([
                        [L, undefined],
                        [L, ""],
                    ]),
                ).to.deep.equal(["1:missing"]);
                expect(
                    flagged([
                        [L, "x"],
                        [L, ""],
                    ]),
                ).to.deep.equal(["1:missing"]);
                expect(
                    flagged([
                        [L, ""],
                        [L, "x"],
                    ]),
                ).to.deep.equal([]);
                expect(
                    flagged([
                        [L, "a"],
                        [L, "b"],
                        [L, "a"],
                    ]),
                ).to.deep.equal(["0:duplicate", "2:duplicate"]);
                expect(
                    flagged([
                        [L, "a"],
                        [L, "b"],
                        [L, "b"],
                    ]),
                ).to.deep.equal(["1:duplicate", "2:duplicate"]);
                expect(
                    flagged([
                        [L, "U"],
                        [L, "U"],
                    ]),
                ).to.deep.equal(["0:duplicate", "1:duplicate"]);
                expect(
                    flagged([
                        [L, " "],
                        [L, "x"],
                    ]),
                ).to.deep.equal([]);
                expect(
                    flagged([
                        [L, "a"],
                        [L, " a "],
                    ]),
                ).to.deep.equal(["0:duplicate", "1:duplicate"]);
                expect(
                    flagged([
                        [L, "a"],
                        [L, "b"],
                    ]),
                ).to.deep.equal([]);
            });
            it("a type that occurs once may have an empty subType", () => {
                expect(flagged([[L, ""]])).to.deep.equal([]);
                expect(
                    flagged([
                        [L, ""],
                        ["Switch", ""],
                    ]),
                ).to.deep.equal([]);
            });
            it("legacy aliases and shared UUIDs are one type", () => {
                expect(
                    flagged([
                        ["Battery", ""],
                        ["BatteryService", ""],
                    ]),
                ).to.deep.equal(["1:missing"]);
                expect(
                    flagged([
                        ["BatteryType", "a"],
                        ["BatteryService", "a"],
                    ]),
                ).to.deep.equal(["0:duplicate", "1:duplicate"]);
                expect(
                    flagged([
                        ["Speaker", ""],
                        ["TelevisionSpeaker", ""],
                    ]),
                ).to.deep.equal(["1:missing"]);
                expect(
                    flagged([
                        [L, ""],
                        ["Battery", ""],
                    ]),
                ).to.deep.equal([]);
            });
            it("disabled services and removed types are ignored", () => {
                const services = [svc([], { name: "A" }), svc([], { name: "B", enabled: false })];
                expect(only(mk(services), "service-subtype-missing")).to.have.length(0);
                for (const removed of REMOVED_SERVICE_TYPES) {
                    expect(
                        flagged([
                            [removed, ""],
                            [removed, ""],
                        ]),
                    ).to.deep.equal([]);
                }
            });
            it("applies to cameras", () => {
                const native: any = mk([]);
                native.cameras = [
                    {
                        enabled: true,
                        name: "Cam",
                        username: "aa:bb:cc:dd:ee:02",
                        pincode: "123-45-678",
                        services: [svc([], { name: "A", subType: "" }), svc([], { name: "B", subType: "" })],
                    },
                ];
                const issues = only(native, "service-subtype-missing");
                expect(issues.map(i => i.target)).to.deep.equal([
                    { list: "cameras", index: 0, service: 1, field: "subType" },
                ]);
            });
        });

        it("a characteristic without an enabled flag is skipped (the backend skips it)", () => {
            const native = mk([svc([{ name: "On", inOutFunction: "ioBroker.State", inOutParameters: "" }])]);
            expect(validateNative(native)).to.deep.equal([]);
        });

        it("scale parameters stored as text are reported", () => {
            const native = mk([
                svc([
                    {
                        name: "A",
                        enabled: true,
                        conversionFunction: "scaleInt",
                        conversionParameters: '{"homekit.min":0}',
                    },
                ]),
            ]);
            const [issue] = only(native, "scale-bounds-invalid");
            expect(issue.params).to.deep.include({ reason: "stored-as-text" });
        });

        it("pins every code with its severity, path and English message", () => {
            const native: any = {
                bridge: {
                    ident: "x",
                    name: "B",
                    username: "aa:bb:cc:dd:ee:01",
                    pincode: "123-45-678",
                    devices: [
                        { name: "", enabled: true, services: [] },
                        { name: "Dup", enabled: true, services: [] },
                        { name: "Dup", enabled: true, services: [] },
                        {
                            name: "Own",
                            enabled: true,
                            publishAsOwnDevice: true,
                            username: "aa:bb:cc:dd:ee:01",
                            pincode: "bad",
                            services: [
                                svc(
                                    [
                                        {
                                            name: "On",
                                            enabled: true,
                                            inOutFunction: "ioBroker.State",
                                            inOutParameters: "",
                                        },
                                        {
                                            name: "Hue",
                                            enabled: true,
                                            inOutFunction: "ioBroker.MultiState",
                                            inOutParameters: [{ readState: "" }],
                                            conversionFunction: "scaleInt",
                                            conversionParameters: {
                                                "homekit.min": 0,
                                                "homekit.max": 0,
                                                "iobroker.min": 0,
                                                "iobroker.max": 1,
                                            },
                                        },
                                        { name: "Script", enabled: true, conversionFunction: "script" },
                                    ],
                                    { name: "L1" },
                                ),
                                svc([], { name: "L2" }),
                            ],
                        },
                    ],
                },
            };
            delete native.bridge.ident;
            expect(validateNative(native).map(i => [i.code, i.severity, i.path, i.message])).to.deep.equal([
                [
                    "bridge-ident-missing",
                    "error",
                    "bridge.ident",
                    "bridge.ident is missing: the bridge cannot be created (it is never generated for an existing config)",
                ],
                [
                    "duplicate-username",
                    "error",
                    "bridge.devices[3].username",
                    "username aa:bb:cc:dd:ee:01 is already used by bridge",
                ],
                ["pincode-invalid", "error", "bridge.devices[3].pincode", "pincode must have the form XXX-XX-XXX"],
                ["device-name-missing", "warn", "bridge.devices[0].name", "device without a name"],
                [
                    "duplicate-device-name",
                    "warn",
                    "bridge.devices",
                    'bridged device name "Dup" is used 2 times (the pinned UUID seeds keep the identities stable)',
                ],
                [
                    "service-subtype-missing",
                    "error",
                    "bridge.devices[3].services[1].subType",
                    "device \"Own\": HomeKit can only tell two services of the same type on one device apart by their subtype. Give 'L2' a unique subtype.",
                ],
                [
                    "characteristic-state-missing",
                    "warn",
                    "bridge.devices[3].services[0].characteristics[0].inOutParameters",
                    'characteristic "On" of service "L1" uses ioBroker.State without a state id',
                ],
                [
                    "multistate-read-missing",
                    "warn",
                    "bridge.devices[3].services[0].characteristics[1].inOutParameters",
                    'characteristic "Hue" of service "L1": no MultiState row has a read state',
                ],
                [
                    "scale-bounds-invalid",
                    "warn",
                    "bridge.devices[3].services[0].characteristics[1].conversionParameters",
                    'characteristic "Hue" of service "L1": scale bounds are invalid (zero-range: homekit)',
                ],
                ["script-conversion", "info", "bridge", "a script conversion is configured"],
            ]);
        });

        it("checks apply to cameras and skip disabled devices; never produce errors", () => {
            const native: any = mk(
                [svc([{ name: "On", enabled: true, inOutFunction: "ioBroker.State", inOutParameters: "" }])],
                { enabled: false },
            );
            native.cameras = [
                {
                    enabled: true,
                    name: "Cam",
                    username: "aa:bb:cc:dd:ee:02",
                    pincode: "123-45-678",
                    services: [svc([{ name: "On", enabled: true, inOutFunction: "ioBroker.State" }])],
                },
            ];
            const issues = validateNative(native);
            expect(issues.map(i => i.code)).to.deep.equal(["characteristic-state-missing"]);
            expect(issues[0].target).to.deep.equal({
                list: "cameras",
                index: 0,
                service: 0,
                characteristic: "On",
                field: "inOutParameters",
            });
            expect(issues.some(i => i.severity === "error")).to.equal(false);
        });
    });

    it("does not mutate and tolerates garbage", () => {
        const input = deepFreeze(loadFixture("d-legacy-edge"));
        validateNative(input);
        expect(validateNative(undefined)).to.deep.equal([]);
        expect(validateNative({ bridge: "x" as any })).to.deep.equal([]);
    });
});

describe('io-package native default "cameras": [] (repochecker W1095)', () => {
    const ioPackage = JSON.parse(fs.readFileSync(join(repoRoot, "io-package.json"), "utf8"));

    it("io-package declares the cameras default and no configVersion/advertiser", () => {
        expect(ioPackage.native.cameras).to.deep.equal([]);
        expect(ioPackage.native).to.not.have.property("configVersion");
        expect(ioPackage.native).to.not.have.property("advertiser");
    });

    it("the io-package default is still detected as a fresh install and migrates as such", () => {
        const defaults = JSON.parse(JSON.stringify(ioPackage.native));
        expect(detectFreshInstall(defaults)).to.equal(true);
        const without = JSON.parse(JSON.stringify(defaults));
        delete without.cameras;
        expect(migrateNative(defaults, { isFreshInstall: true }).native).to.deep.equal(
            migrateNative(without, { isFreshInstall: true }).native,
        );
    });

    for (const name of ["b-typical-bridge"]) {
        it(`${name}: existing v0 config is not fresh and migrates identically with cameras absent or []`, () => {
            const absent = loadFixture(name);
            delete absent.cameras;
            const empty = { ...loadFixture(name), cameras: [] };
            expect(detectFreshInstall(absent)).to.equal(false);
            expect(detectFreshInstall(empty)).to.equal(false);
            const a = migrateNative(absent, { isFreshInstall: false });
            const e = migrateNative(empty, { isFreshInstall: false });
            expect(a.native).to.deep.equal(e.native);
            expect(a.native.cameras).to.deep.equal([]);
            expect(a.changed).to.equal(true);
            expect(e.changed).to.equal(true);
            expect(a.notes).to.deep.equal(e.notes);
            expect(a.native).to.deep.equal(loadFixture(name, "v1.expected"));
        });
    }
});

describe("step 0001: conversion rename", () => {
    const OLD = "HomematicControlModeToHomekitHeathingCoolingState";
    const NEW = "HomematicControlModeToHomekitHeatingCoolingState";
    const mk = (fn: string) => [
        {
            name: "x",
            services: [
                {
                    name: "s",
                    type: "Thermostat",
                    characteristics: [
                        { name: "c", conversionFunction: fn },
                        { name: "d", conversionFunction: "passthrough" },
                    ],
                },
            ],
        },
    ];
    it("renames the stored name in bridge devices and cameras, leaves other conversions alone", () => {
        const out = migrateNative(
            { bridge: { ident: "i", devices: mk(OLD) as any } as any, cameras: mk(OLD) as any },
            { isFreshInstall: false },
        ).native as any;
        expect(out.bridge.devices[0].services[0].characteristics.map((c: any) => c.conversionFunction)).to.deep.equal([
            NEW,
            "passthrough",
        ]);
        expect(out.cameras[0].services[0].characteristics[0].conversionFunction).to.equal(NEW);
    });
    it("keeps an already canonical name and does not touch the input", () => {
        const input = deepFreeze({ bridge: { ident: "i", devices: mk(OLD) as any } as any });
        migrateNative(input, { isFreshInstall: false });
        expect(input.bridge.devices[0].services[0].characteristics[0].conversionFunction).to.equal(OLD);
        const out = migrateNative({ bridge: { ident: "i", devices: mk(NEW) as any } as any }, { isFreshInstall: false })
            .native as any;
        expect(out.bridge.devices[0].services[0].characteristics[0].conversionFunction).to.equal(NEW);
    });
});
