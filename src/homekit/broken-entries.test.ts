import { describe, it, afterEach } from "mocha";
import assert from "node:assert/strict";
import sinon from "sinon";
import { Bridge, Service, uuid, type Accessory } from "@homebridge/hap-nodejs";
import {
    createAdapterMock,
    createFakeFactory,
    createFakeLogger,
    deinitHAP,
    makeTempDir,
    stubHap,
    THomeKitBridge,
    TIOBrokerAdapter,
} from "../../test/helpers/helpers";

const sandbox = sinon.createSandbox();

const service = (extra: Record<string, unknown> = {}): any => ({
    name: "Light",
    type: "Lightbulb",
    subType: "",
    characteristics: [],
    ...extra,
});
const lamp = (name: unknown, extra: Record<string, unknown> = {}): any => ({
    name,
    enabled: true,
    services: [service()],
    ...extra,
});
const own = (name: unknown, username: string, extra: Record<string, unknown> = {}): any =>
    lamp(name, { publishAsOwnDevice: true, username, pincode: "111-11-111", ...extra });

/** fails unexpectedly while its services are built, after the accessory exists */
const broken = (name: unknown, extra: Record<string, unknown> = {}): any => lamp(name, { services: {}, ...extra });
const camera = (name: unknown, port: number, extra: Record<string, unknown> = {}): any => ({
    ident: "I",
    name,
    enabled: true,
    username: `AA:BB:CC:DD:EE:0${port}`,
    pincode: "111-11-111",
    port,
    source: "x",
    ffmpegCommandLine: { snapshot: [], stream: [], streamAudio: [] },
    services: [],
    ...extra,
});

function startBridge(devices: unknown, extra: Record<string, unknown> = {}) {
    const { published } = stubHap(sandbox);
    const logger = createFakeLogger();
    const config: any = {
        ident: "I",
        name: "Bridge",
        username: "AA:BB:CC:DD:EE:00",
        pincode: "123-45-678",
        port: 1,
        folderNamesInHomeKit: true,
        devices,
        ...extra,
    };
    const bridge = new THomeKitBridge(config, createFakeFactory(), logger);
    const bridged = () => (published[0].accessory as any).bridgedAccessories as Accessory[];
    const identities = () => bridged().map(a => [a.displayName, a.UUID]);
    const names = () => published.map(p => p.accessory.displayName);
    return { bridge, logger, published, bridged, identities, names };
}

async function startAdapterWith(native: Record<string, unknown>) {
    const { published } = stubHap(sandbox);
    const mock = createAdapterMock({
        configVersion: 1,
        firstTimeInitialized: true,
        bridge: {
            ident: "I",
            name: "Bridge",
            username: "AA:BB:CC:DD:EE:00",
            pincode: "123-45-678",
            port: 1,
            devices: [lamp("A")],
        },
        cameras: [],
        ...native,
    });
    const errors: string[] = [];
    (mock.adapter.log as any).error = (m: string) => void errors.push(m);
    new TIOBrokerAdapter(mock.adapter as any, makeTempDir());
    await (mock.adapter as any).readyHandler();
    const connected = () => mock.adapter.setStateAsync.lastCall.args[1].val;
    return { published, errors, connected, names: () => published.map(p => p.accessory.displayName) };
}

describe("broken service and characteristic entries", () => {
    afterEach(() => sandbox.restore());

    for (const characteristics of [undefined, null, {}, 5]) {
        it(`a service with the characteristics ${JSON.stringify(characteristics)} has none, also with folder names`, async () => {
            const bad = lamp("Bad", { groupString: "EG", services: [service({ name: "Bad", characteristics })] });
            const { bridge, logger, bridged } = startBridge([bad]);

            assert.equal(await bridge.publishResult, true);
            assert.ok(bridged()[0].services.some(s => s.UUID === Service.Lightbulb.UUID));
            assert.deepEqual(logger.messages.error, []);
        });
    }

    for (const entry of [null, 5, "x"]) {
        it(`only the service entry ${JSON.stringify(entry)} is skipped`, async () => {
            const bad = lamp("Bad", {
                services: [service({ subType: "a" }), entry, service({ name: "Two", subType: "b", linkTo: "Light" })],
            });
            const { bridge, logger, bridged } = startBridge([bad]);

            assert.equal(await bridge.publishResult, true);
            const services = bridged()[0].services.filter(s => s.UUID === Service.Lightbulb.UUID);
            assert.deepEqual(
                services.map(s => s.subtype),
                ["a", "b"],
            );
            assert.equal(services[0].linkedServices.length, 1);
            assert.deepEqual(logger.messages.error.length, 1);
            assert.match(logger.messages.error[0], /^device "Bad": service number 2 /);
        });

        it(`only the characteristic entry ${JSON.stringify(entry)} is skipped`, async () => {
            const on = { name: "On", enabled: true, inOutFunction: "const", inOutParameters: true };
            const { bridge, logger, bridged } = startBridge([
                lamp("Bad", { groupString: "EG", services: [service({ name: "Bad", characteristics: [entry, on] })] }),
            ]);

            assert.equal(await bridge.publishResult, true);
            const light = bridged()[0].getService(Service.Lightbulb)!;
            assert.ok(light.characteristics.some(c => c.displayName === "On"));
            assert.equal(logger.messages.error.length, 1);
            assert.match(logger.messages.error[0], /^device "Bad": characteristic number 1 of service "Bad" /);
        });
    }

    it("invalid permissions are ignored, so that HomeKit is still served the device", async () => {
        for (const perms of [[], ["nope"], "pr", 5]) {
            const on = {
                name: "On",
                enabled: true,
                inOutFunction: "const",
                inOutParameters: true,
                properties: { perms },
            };
            const { bridge, logger, published } = startBridge([
                lamp("A", { services: [service({ characteristics: [on] })] }),
            ]);
            await bridge.publishResult;

            assert.equal((published[0].accessory as any).servedBridgedAccessories().length, 1, JSON.stringify(perms));
            assert.match(logger.messages.warn.join("\n"), /permissions/);
            sandbox.restore();
        }
    });
});

describe("device names", () => {
    afterEach(() => sandbox.restore());

    it("a name stored as a number counts as its text and keeps the identity", async () => {
        const named = (name: unknown): any =>
            lamp(name, {
                groupString: "EG",
                services: [service({ name, linkTo: "" }), service({ name: "Extra", subType: "b", linkTo: name })],
            });
        const { bridge, logger, bridged, identities } = startBridge([named(5), lamp(5), own(7, "AA:BB:CC:DD:EE:01")]);

        assert.equal(await bridge.publishResult, true);
        assert.deepEqual(identities(), [
            ["5", uuid.generate("I:5")],
            ["5_1", uuid.generate("I:5_1")],
        ]);
        const [first, second] = bridged()[0].services.filter(s => s.UUID === Service.Lightbulb.UUID);
        assert.equal(first.displayName, "5");
        assert.equal(first.getCharacteristic("Name")!.value, "EG / 5");
        assert.deepEqual(first.linkedServices, [second]);
        assert.deepEqual(logger.messages.error, []);
        assert.match(logger.messages.info.join("\n"), /adding 5 \(EG\) /);
    });

    // the last column is what the identity has always been derived from
    for (const [title, name, stored] of [
        ["empty", "", ""],
        ["missing", undefined, "undefined"],
        ["null", null, "null"],
        ["an object", { a: 1 }, "[object Object]"],
    ] as const) {
        it(`a name that is ${title} gets a fallback name, a warning and the identity of the stored value`, async () => {
            const { bridge, logger, identities, names } = startBridge(
                [lamp(name, { groupString: "EG" }), lamp(name), own(name, "AA:BB:CC:DD:EE:01")],
                { folderNamesInHomeKit: false },
            );

            assert.equal(await bridge.publishResult, true);
            assert.deepEqual(identities(), [
                ["Device", uuid.generate(`I:${stored}`)],
                ["Device_1", uuid.generate(`I:${stored}_1`)],
            ]);
            assert.equal(names()[1], "Device_2");
            assert.equal(logger.messages.warn.filter(m => /^device number \d \(.+\) has no name/.test(m)).length, 3);
            assert.match(logger.messages.warn.join("\n"), /device number 1 \(EG\) has no name/);
        });
    }

    it("a pinned identity comes first and takes the fallback name", async () => {
        const { bridge, identities } = startBridge([lamp("", { hapUuidSeed: "I:Old" })]);
        await bridge.publishResult;

        assert.deepEqual(identities(), [["Device", uuid.generate("I:Old")]]);
    });

    it("an empty bridge name gets a fallback; the identity of the bridge does not use it", async () => {
        const { bridge, logger, published } = startBridge([lamp("A")], { name: "" });

        assert.equal(await bridge.publishResult, true);
        assert.equal(published[0].accessory.displayName, "Yahka");
        assert.equal(published[0].accessory.UUID, uuid.generate("I"));
        assert.match(logger.messages.warn.join("\n"), /bridge has no name/);
    });

    it("a camera without a name is published with a fallback name and the identity of the stored value", async () => {
        const { published, errors, connected, names } = await startAdapterWith({
            cameras: [camera("", 2), camera(9, 3)],
        });
        try {
            assert.deepEqual(names(), ["Bridge", "Camera", "9"]);
            assert.equal(published[1].accessory.UUID, uuid.generate("I:"));
            assert.equal(published[2].accessory.UUID, uuid.generate("I:9"));
            assert.deepEqual(errors, []);
            assert.equal(connected(), true);
        } finally {
            deinitHAP();
        }
    });
});

describe("a device that HomeKit refuses to take", () => {
    afterEach(() => sandbox.restore());

    it("is left out alone past the limit of 149: the first ones are published in their order", async () => {
        const many = Array.from({ length: 151 }, (_, i) => lamp(`L${i}`, { services: [] }));
        const { bridge, logger, identities } = startBridge(many);

        assert.equal(await bridge.publishResult, true);
        assert.deepEqual(
            identities(),
            many.slice(0, 149).map(d => [d.name, uuid.generate(`I:${d.name}`)]),
        );
        const refused = logger.messages.warn.filter(m => m.startsWith("could not add device "));
        assert.equal(refused.length, 2);
        assert.match(refused[0], /^could not add device L149 .*Cannot Bridge more than 149 Accessories/);
        assert.match(refused[1], /^could not add device L150 /);
        assert.deepEqual(logger.messages.error, []);
    });

    it("is left out alone for a repeated UUID: the first one stays", async () => {
        // the identity rules never give two devices one UUID, so HAP's refusal is forced
        const add = Bridge.prototype.addBridgedAccessory;
        const taken = uuid.generate("I:A");
        sandbox.stub(Bridge.prototype, "addBridgedAccessory").callsFake(function (this: Bridge, accessory, defer) {
            if (accessory.displayName === "B") {
                accessory.UUID = taken;
            }
            return add.call(this, accessory, defer);
        });
        const { bridge, logger, identities } = startBridge([lamp("A"), lamp("B"), lamp("C")]);

        assert.equal(await bridge.publishResult, true);
        assert.deepEqual(
            identities().map(([name]) => name),
            ["A", "C"],
        );
        assert.match(logger.messages.warn.join("\n"), /could not add device B .*same UUID/);
    });
});

describe("a bridged device that cannot be built", () => {
    afterEach(() => sandbox.restore());

    it("keeps the whole bridge offline with one error; own devices start", async () => {
        const { bridge, logger, names } = startBridge([
            lamp("Before"),
            broken("Bad"),
            own("Own", "AA:BB:CC:DD:EE:01"),
            broken("Worse"),
        ]);

        assert.equal(await bridge.publishResult, false);
        assert.deepEqual(names(), ["Own"]);
        assert.equal(logger.messages.error.length, 1);
        assert.match(logger.messages.error[0], /^bridge Bridge is not published.*Bad.*Worse/);
        await bridge.shutdown();
    });

    it("does not let an own device of the same name take over its identity", async () => {
        const { bridge, published } = startBridge([broken("Lamp"), own("Lamp", "AA:BB:CC:DD:EE:01")]);
        await bridge.publishResult;

        assert.equal(published[0].accessory.UUID, uuid.generate("I:Lamp_1"));
    });

    it("a broken own device is not published; the bridge and the other own devices are", async () => {
        const { bridge, logger, names } = startBridge([
            broken("Own", { publishAsOwnDevice: true, username: "AA:BB:CC:DD:EE:01", pincode: "111-11-111" }),
            own("Fine", "AA:BB:CC:DD:EE:02"),
            lamp("After"),
        ]);

        assert.equal(await bridge.publishResult, false);
        assert.deepEqual(names(), ["Bridge", "Fine"]);
        assert.equal(logger.messages.error.length, 1);
        assert.match(logger.messages.error[0], /^device Own could not be created and is not published/);
    });

    it("cameras and own devices start next to a bridge that stays offline", async () => {
        const devices = [broken("Bad"), own("Own", "AA:BB:CC:DD:EE:01")];
        const { errors, connected, names } = await startAdapterWith({
            bridge: {
                ident: "I",
                name: "Bridge",
                username: "AA:BB:CC:DD:EE:00",
                pincode: "123-45-678",
                port: 1,
                devices,
            },
            cameras: [camera("Bad", 2, { services: {} }), camera("Fine", 3)],
        });
        try {
            assert.deepEqual(names(), ["Own", "Fine"]);
            assert.equal(errors.length, 2, errors.join("\n"));
            assert.equal(connected(), false);
        } finally {
            deinitHAP();
        }
    });

    for (const services of [{}, "abc", 5]) {
        it(`says in plain words that the service list ${JSON.stringify(services)} is no list`, async () => {
            const { bridge, logger } = startBridge([lamp("Bad", { services })]);
            await bridge.publishResult;

            assert.match(logger.messages.error[0], /Bad \(the service list is not a list\)/);
        });
    }

    it("an empty text as service list stays an empty list", async () => {
        const { bridge, bridged } = startBridge([lamp("A", { services: "" })]);

        assert.equal(await bridge.publishResult, true);
        assert.equal(bridged().length, 1);
    });

    for (const devices of [{}, "abc", 5]) {
        it(`a device list ${JSON.stringify(devices)} publishes no empty bridge`, async () => {
            const { errors, connected, names } = await startAdapterWith({
                bridge: {
                    ident: "I",
                    name: "Bridge",
                    username: "AA:BB:CC:DD:EE:00",
                    pincode: "123-45-678",
                    port: 1,
                    devices,
                },
                cameras: [camera("Fine", 3)],
            });
            try {
                assert.deepEqual(names(), []);
                assert.match(errors.join("\n"), /startup failed/);
                assert.equal(connected(), false);
            } finally {
                deinitHAP();
            }
        });
    }

    it("entries that are not devices or cameras are skipped and block nothing", async () => {
        const devices = [null, 5, lamp("After"), []];
        const { published, errors, connected, names } = await startAdapterWith({
            bridge: {
                ident: "I",
                name: "Bridge",
                username: "AA:BB:CC:DD:EE:00",
                pincode: "123-45-678",
                port: 1,
                devices,
            },
            cameras: [null, camera("Fine", 3)],
        });
        try {
            assert.deepEqual(names(), ["Bridge", "Fine"]);
            assert.deepEqual(
                (published[0].accessory as any).bridgedAccessories.map((a: Accessory) => a.UUID),
                [uuid.generate("I:After")],
            );
            assert.deepEqual(errors, []);
            assert.equal(connected(), true);
        } finally {
            deinitHAP();
        }
    });
});
