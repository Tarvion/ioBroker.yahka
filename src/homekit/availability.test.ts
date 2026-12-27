/**
 * The optional conversion of a device's availability state, run through the real TIOBrokerAdapter: first read, change
 * notification, get, set, pushes to HomeKit and the refresh after recovery.
 */
import { afterEach, beforeEach, describe, it } from "mocha";
import { expect } from "chai";
import sinon from "sinon";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Characteristic, HAPStatus, Service } from "@homebridge/hap-nodejs";
import { TIOBrokerAdapter, createAdapterMock, deinitHAP, loadFixture, stubHap } from "../../test/helpers/helpers";
import "../functions/register";

const STATE = "dev.0.UNREACH";

const tick = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
};

interface ISetup {
    /** stored value of the availability state; omit for a state that does not exist */
    value?: unknown;
    conversion?: string;
    parameters?: unknown;
}

describe("availability state conversion", () => {
    let sandbox: sinon.SinonSandbox;

    beforeEach(() => {
        sandbox = sinon.createSandbox();
    });
    afterEach(() => {
        sandbox.restore();
        deinitHAP();
    });

    async function start(setup: ISetup) {
        const hap = stubHap(sandbox);
        const config = loadFixture("b-typical-bridge", "v1.expected");
        config.bridge.devices = [
            {
                configType: "customdevice",
                enabled: true,
                name: "Dev",
                category: 5,
                manufacturer: "m",
                model: "mm",
                serial: "ss",
                firmware: "",
                groupString: "",
                availableState: STATE,
                ...(setup.conversion === undefined ? {} : { availableStateConversionFunction: setup.conversion }),
                ...(setup.parameters === undefined ? {} : { availableStateConversionParameters: setup.parameters }),
                services: [
                    {
                        name: "Dev",
                        type: "Switch",
                        subType: "",
                        characteristics: [
                            {
                                name: "On",
                                enabled: true,
                                inOutFunction: "ioBroker.State",
                                inOutParameters: "dev.0.on",
                                conversionFunction: "passthrough",
                            },
                        ],
                    },
                ],
                hapUuidSeed: "Yahka-0:Dev",
            },
        ];
        const states: Record<string, unknown> = { "dev.0.on": false };
        if ("value" in setup) {
            states[STATE] = setup.value;
        }
        // like js-controller: every read hands out a fresh object, a missing state is null
        const read = (id: string): unknown => (id in states ? { val: states[id], ack: true } : null);
        const writes: unknown[] = [];
        const mock = createAdapterMock(config);
        const adapter = mock.adapter as any;
        adapter.getForeignState = (id: string, cb: (e: null, s: unknown) => void): void => cb(null, read(id));
        adapter.getForeignStateAsync = (id: string): Promise<unknown> => Promise.resolve(read(id));
        adapter.setForeignState = (id: string, val: unknown, _ack: boolean, cb: () => void): void => {
            writes.push([id, val]);
            states[id] = val;
            cb();
        };
        adapter.subscribeForeignStatesAsync = sinon.stub().resolves();
        new TIOBrokerAdapter(adapter, join(tmpdir(), `yahka-availability-${process.pid}`));
        await adapter.readyHandler();
        await tick();

        const characteristic = hap.published[0].accessory.bridgedAccessories[0]
            .getService(Service.Switch)!
            .getCharacteristic(Characteristic.On);
        const updates = sandbox.spy(characteristic, "updateValue");
        const change = async (id: string, val: unknown): Promise<void> => {
            states[id] = val;
            adapter.stateChangeHandler(id, { val, ack: true });
            await tick();
        };
        const texts = (level: "warn" | "debug" | "error"): string[] =>
            adapter.log[level].args.map((a: unknown[]) => String(a[0]));
        return {
            characteristic,
            updates,
            writes,
            states,
            change,
            setAvailability: (val: unknown) => change(STATE, val),

            /** notifies with this very object, as a sender that reuses it would; `stored` is what a read returns */
            deliver: async (id: string, state: { val: unknown; ack: boolean }, stored: unknown): Promise<void> => {
                states[id] = stored;
                adapter.stateChangeHandler(id, state);
                await tick();
            },
            warnings: (): string[] => texts("warn").filter(m => m.includes("availability state")),
            errors: () => texts("error"),
            debugs: () => texts("debug").filter(m => m.includes("availability state")),
            get: async (): Promise<unknown> => characteristic.handleGetRequest().catch((status: unknown) => status),
            set: async (value: boolean): Promise<unknown> =>
                characteristic.handleSetRequest(value).then(
                    () => "ok",
                    (status: unknown) => status,
                ),
        };
    }

    /** every path agrees: a refused device rejects get and set and drops pushes, an available one serves them */
    async function expectAvailable(dev: Awaited<ReturnType<typeof start>>, available: boolean): Promise<void> {
        const before = dev.characteristic.value;
        await dev.change("dev.0.on", !before);
        expect(dev.characteristic.value, "push").to.equal(available ? !before : before);
        if (available) {
            expect(await dev.get(), "get").to.equal(!before);
            expect(await dev.set(!!before), "set").to.equal("ok");
        } else {
            expect(await dev.get(), "get").to.equal(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
            const written = dev.writes.length;
            expect(await dev.set(!before), "set").to.equal(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
            expect(dev.writes.length).to.equal(written);
        }
    }

    describe("without a conversion (unchanged behaviour)", () => {
        for (const [label, setup, available] of [
            ["true", { value: true }, true],
            ["false", { value: false }, false],
            ["null", { value: null }, false],
            ["a missing state", {}, false],
            ['the text "false"', { value: "false" }, true],
        ] as Array<[string, ISetup, boolean]>) {
            it(`${label}: ${available ? "available" : "not available"}`, async () => {
                const dev = await start(setup);
                await expectAvailable(dev, available);
                expect(dev.warnings()).to.deep.equal([]);
            });
        }
        it("unused parameters without a function change nothing", async () => {
            const dev = await start({ value: true, parameters: { mappings: [] } });
            await expectAvailable(dev, true);
            await dev.setAvailability(false);
            await expectAvailable(dev, false);
        });
    });

    describe("invert (Homematic UNREACH)", () => {
        for (const [label, setup, available] of [
            ["false", { value: false }, true],
            ["true", { value: true }, false],
            ["null", { value: null }, true],
            ["a missing state", {}, true],
        ] as Array<[string, ISetup, boolean]>) {
            it(`${label}: ${available ? "available" : "not available"}`, async () => {
                const dev = await start({ ...setup, conversion: "invert" });
                await expectAvailable(dev, available);
                expect(dev.warnings()).to.deep.equal([]);
            });
        }

        for (const [text, available] of [
            ["false", true],
            ["0", true],
            ["true", false],
            ["1", false],
        ] as Array<[string, boolean]>) {
            it(`the text ${JSON.stringify(text)}: ${available ? "available" : "not available"}`, async () => {
                const dev = await start({ value: text, conversion: "invert" });
                await expectAvailable(dev, available);
                expect(dev.warnings()).to.deep.equal([]);
            });
        }

        it("offline, then online again: every value is pushed exactly once", async () => {
            const dev = await start({ value: false, conversion: "invert" });
            await dev.setAvailability(true);
            await dev.change("dev.0.on", true); // dropped
            expect(dev.updates.callCount).to.equal(0);
            await dev.setAvailability(false);
            expect(dev.updates.args).to.deep.equal([[1]]); // a read turns true into 1, as before
        });
    });

    describe("a change and a read see the same value (booleans are not turned into numbers)", () => {
        const cases: Array<[string, string, unknown]> = [
            [
                "a map entry for true and false",
                "map",
                {
                    mappings: [
                        { left: "true", right: "false" },
                        { left: "false", right: "true" },
                    ],
                },
            ],
            [
                "a script using value === false",
                "script",
                { toHomeKit: "return value === false;", toIOBroker: "return value" },
            ],
        ];
        for (const [label, conversion, parameters] of cases) {
            it(label, async () => {
                const dev = await start({ value: false, conversion, parameters });
                await expectAvailable(dev, true);
                await dev.setAvailability(true);
                await expectAvailable(dev, false);
                await dev.change("dev.0.on", !dev.characteristic.value);
                dev.updates.resetHistory();
                // only the change notification of the availability state can trigger this refresh
                await dev.setAvailability(false);
                expect(dev.updates.callCount).to.equal(1);
                expect(dev.warnings()).to.deep.equal([]);
            });
        }
        it("a numeric text stays a text on a change", async () => {
            const dev = await start({
                value: "1",
                conversion: "script",
                parameters: { toHomeKit: "return value === '1';", toIOBroker: "return value" },
            });
            await dev.setAvailability("0");
            await expectAvailable(dev, false);
            await dev.change("dev.0.on", true);
            dev.updates.resetHistory();
            await dev.setAvailability("1");
            expect(dev.updates.callCount).to.equal(1);
        });
    });

    describe("the delivered state object is left alone", () => {
        // get, set and pushes read the state again; what a notification carried shows in the refresh after a recovery
        it("delivered twice: the script sees false both times", async () => {
            const dev = await start({
                value: false,
                conversion: "script",
                parameters: { toHomeKit: "return value === false;", toIOBroker: "return value" },
            });
            const state = { val: false, ack: true };
            for (let round = 0; round < 2; round++) {
                await dev.setAvailability(true);
                dev.updates.resetHistory();
                await dev.deliver(STATE, state, false);
                expect(dev.updates.callCount, `delivery ${round + 1}`).to.equal(1);
            }
            expect(state).to.deep.equal({ val: false, ack: true });
        });

        it("delivered again with a new value: it arrives converted", async () => {
            const dev = await start({ value: true });
            const state = { val: "0", ack: true };
            await dev.deliver("dev.0.on", state, "0");
            state.val = "1";
            await dev.deliver("dev.0.on", state, "1");
            expect(dev.characteristic.value).to.equal(true);
            expect(state).to.deep.equal({ val: "1", ack: true });
        });

        it("delivered again with a new value: it arrives unconverted", async () => {
            const dev = await start({
                value: "1",
                conversion: "script",
                parameters: { toHomeKit: "return value !== 'gone';", toIOBroker: "return value" },
            });
            const state = { val: "1", ack: true };
            await dev.deliver(STATE, state, "1");
            state.val = "gone";
            await dev.deliver(STATE, state, "gone");
            dev.updates.resetHistory();
            await dev.setAvailability("1"); // only a recovery from "gone" refreshes
            expect(dev.updates.callCount).to.equal(1);
        });
    });

    describe("text results", () => {
        for (const [result, available] of [
            ["false", false],
            ["0", false],
            ["", false],
            ["no", true],
        ] as Array<[string, boolean]>) {
            it(`${JSON.stringify(result)}: ${available ? "available" : "not available"}`, async () => {
                const dev = await start({
                    value: true,
                    conversion: "script",
                    parameters: { toHomeKit: `return ${JSON.stringify(result)};`, toIOBroker: "return value" },
                });
                await expectAvailable(dev, available);
            });
        }
    });

    describe("no usable answer: available, one warning per device, then debug", () => {
        // e.g. a conversion of a newer version, or an inherited property name
        for (const name of ["fromTheFuture", "toString", "constructor"]) {
            it(`an unknown conversion name (${name})`, async () => {
                const dev = await start({ value: false, conversion: name });
                await expectAvailable(dev, true);
                await dev.setAvailability(true);
                await dev.setAvailability(false);
                await expectAvailable(dev, true);
                expect(dev.warnings()).to.have.length(1);
                expect(dev.warnings()[0]).to.include("[Dev]").and.include(STATE).and.include("is unknown");
            });
        }
        for (const [label, conversion, parameters, reason] of [
            [
                "a throwing script",
                "script",
                { toHomeKit: "throw new Error('boom');", toIOBroker: "return value" },
                "failed (boom)",
            ],
            [
                "a script returning nothing",
                "script",
                { toHomeKit: "", toIOBroker: "return value" },
                "returned undefined",
            ],
            [
                "a script returning NaN",
                "script",
                { toHomeKit: "return NaN;", toIOBroker: "return value" },
                "returned NaN",
            ],
            [
                "a script returning null",
                "script",
                { toHomeKit: "return null;", toIOBroker: "return value" },
                "returned null",
            ],
            [
                "a value without a map entry",
                "map",
                { mappings: [{ left: "x", right: "false" }] },
                "returned undefined for the value true",
            ],
            [
                "a script with a syntax error",
                "script",
                { toHomeKit: "return (", toIOBroker: "return value" },
                "could not be created",
            ],
            ["a script without parameters", "script", undefined, "could not be created"],
            ["a map without parameters", "map", undefined, "could not be created"],
        ] as Array<[string, string, unknown, string]>) {
            it(label, async () => {
                const dev = await start({ value: true, conversion, parameters });
                await expectAvailable(dev, true);
                await dev.setAvailability(false);
                await dev.setAvailability(true);
                await expectAvailable(dev, true);
                expect(dev.warnings()).to.have.length(1);
                expect(dev.warnings()[0]).to.include("[Dev]").and.include(STATE).and.include(reason);
                if (reason !== "could not be created") {
                    expect(dev.debugs().length).to.be.greaterThan(0);
                    expect(dev.errors()).to.deep.equal([]);
                }
            });
        }
    });
});
