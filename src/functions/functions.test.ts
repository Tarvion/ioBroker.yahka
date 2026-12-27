import { expect } from "chai";
import * as sinon from "sinon";
import { Characteristic } from "@homebridge/hap-nodejs";
import { utils } from "@iobroker/testing";
import "./register";
import type { ISubscriptionRequest } from "../adapter";
import { conversionFactory, functionFactory, inOutFactory } from "./factory";
import { TIoBrokerInOutFunction_Const } from "./io/const";
import { TIoBrokerConversion_Script } from "./conversions/script";
import { TIoBrokerConversion_Passthrough } from "./conversions/passthrough";
import { TIoBrokerInOutFunction_MultiState } from "./io/multi-state";
import { TIoBrokerInOutFunction_HomematicWindowCovering_TargetPosition } from "./io/homematic-covering";

const { adapter } = utils.unit.createMocks({ name: "yahka", instance: 0 });
const ad = adapter as any;

const conv = (name: string, params?: any): any => functionFactory.createConversionFunction(ad, name, params);
const io = (name: string, params?: any): any => functionFactory.createInOutFunction(ad, name, params);

describe("function factory", () => {
    it("registers exactly these inOut functions", () => {
        expect(Object.keys(inOutFactory).sort()).to.deep.equal(
            [
                "const",
                "ioBroker.MultiState",
                "ioBroker.State",
                "ioBroker.State.Defered",
                "ioBroker.State.OnlyACK",
                "ioBroker.homematic.Dimmer.Brightness",
                "ioBroker.homematic.Dimmer.On",
                "ioBroker.homematic.WindowCovering.TargetPosition",
            ].sort(),
        );
    });

    it("registers exactly these conversions, including the misspelled Homematic name and the corrected one", () => {
        expect(Object.keys(conversionFactory).sort()).to.deep.equal(
            [
                "HomematicControlModeToHomekitHeathingCoolingState",
                "HomematicControlModeToHomekitHeatingCoolingState",
                "HomematicDirectionToHomekitPositionState",
                "HomematicValveLevelToHomekitHeatingCoolingState",
                "hue",
                "inverse",
                "invert",
                "level255",
                "map",
                "passthrough",
                "round",
                "scaleFloat",
                "scaleInt",
                "script",
            ].sort(),
        );
    });

    it("unknown inOut name falls back to const (returning the parameters)", () => {
        for (const name of ["does.not.exist", undefined, ""]) {
            const f = io(name as any, "x");
            expect(f).to.be.instanceOf(TIoBrokerInOutFunction_Const);
            let got: any;
            f.fromIOBroker((_e: unknown, v: unknown) => (got = v));
            expect(got).to.equal("x");
        }
    });

    it("unknown conversion name falls back to passthrough", () => {
        for (const name of ["does.not.exist", undefined, ""]) {
            const f = conv(name as any);
            expect(f).to.be.instanceOf(TIoBrokerConversion_Passthrough);
            expect(f.toHomeKit(5)).to.equal(5);
            expect(f.toIOBroker("a")).to.equal("a");
        }
    });

    it("registered factories with invalid parameters return undefined (the adapter logs an error)", () => {
        expect(io("ioBroker.State", 5)).to.equal(undefined);
        expect(io("ioBroker.State.Defered", {})).to.equal(undefined);
        expect(io("ioBroker.State.OnlyACK", null)).to.equal(undefined);
        expect(io("ioBroker.MultiState", 7)).to.equal(undefined);
        expect(io("ioBroker.homematic.WindowCovering.TargetPosition", [])).to.equal(undefined);
        expect(io("ioBroker.homematic.Dimmer.On", "x")).to.equal(undefined);
        expect(io("ioBroker.homematic.Dimmer.Brightness", {})).to.equal(undefined);
        expect(conv("map", {})).to.equal(undefined);
    });

    it("quirk: map/scale with undefined parameters throw instead of returning undefined", () => {
        expect(() => conv("map", undefined)).to.throw(TypeError);
        expect(() => conv("scaleInt", undefined)).to.throw(TypeError);
    });
});

describe("conversions (value tables)", () => {
    const scaleParams = { "homekit.min": 0, "homekit.max": 100, "iobroker.min": 0, "iobroker.max": 254 };

    it("scaleInt rounds", () => {
        const c = conv("scaleInt", scaleParams);
        expect(c.toHomeKit(0)).to.equal(0);
        expect(c.toHomeKit(127)).to.equal(50);
        expect(c.toHomeKit(254)).to.equal(100);
        expect(c.toHomeKit(100)).to.equal(39);
        expect(c.toIOBroker(50)).to.equal(127);
        expect(c.toIOBroker(33)).to.equal(84);
        expect(c.toHomeKit("127")).to.equal(50);
    });

    it("scaleFloat does not round", () => {
        const c = conv("scaleFloat", scaleParams);
        expect(c.toHomeKit(127)).to.be.closeTo(50, 1e-9);
        expect(c.toHomeKit(100)).to.be.closeTo(39.37007874, 1e-6);
        expect(c.toIOBroker(33)).to.be.closeTo(83.82, 1e-9);
    });

    it("scale with incomplete parameters falls back to 0..1 <-> 0..1", () => {
        const c = conv("scaleFloat", {});
        expect(c.toHomeKit(0.25)).to.be.closeTo(0.25, 1e-12);
        expect(c.toIOBroker(0.75)).to.be.closeTo(0.75, 1e-12);
    });

    it("scale with a reversed range", () => {
        const c = conv("scaleFloat", { "homekit.min": 0, "homekit.max": 100, "iobroker.min": 100, "iobroker.max": 0 });
        expect(c.toHomeKit(100)).to.be.closeTo(0, 1e-9);
        expect(c.toHomeKit(0)).to.be.closeTo(100, 1e-9);
    });

    it("level255", () => {
        const c = conv("level255");
        expect(c.toHomeKit(255)).to.equal(100);
        expect(c.toHomeKit(0)).to.equal(0);
        expect(c.toHomeKit(51)).to.be.closeTo(20, 1e-9);
        expect(c.toIOBroker(100)).to.equal(255);
        expect(c.toIOBroker(20)).to.be.closeTo(51, 1e-9);
    });

    it("hue (0..360 <-> 0..65535)", () => {
        const c = conv("hue");
        expect(c.toHomeKit(65535)).to.equal(360);
        expect(c.toHomeKit(0)).to.equal(0);
        expect(c.toIOBroker(360)).to.equal(65535);
        expect(c.toIOBroker(180)).to.be.closeTo(32767.5, 1e-9);
    });

    it("inverse (max - value, both directions)", () => {
        const c = conv("inverse", 100);
        expect(c.toHomeKit(30)).to.equal(70);
        expect(c.toIOBroker(70)).to.equal(30);
        expect(conv("inverse", "254").toHomeKit("4")).to.equal(250);
    });

    it("map: left = ioBroker, right = HomeKit, no match -> undefined", () => {
        const c = conv("map", {
            mappings: [
                { left: true, right: 0 },
                { left: false, right: 1 },
                { left: "x", right: 5 },
            ],
        });
        expect(c.toHomeKit(true)).to.equal(0);
        expect(c.toHomeKit(false)).to.equal(1);
        expect(c.toHomeKit("x")).to.equal(5);
        expect(c.toIOBroker(0)).to.equal(true);
        expect(c.toIOBroker(1)).to.equal(false);
        expect(c.toIOBroker(5)).to.equal("x");
        expect(c.toHomeKit("unknown")).to.equal(undefined);
        expect(c.toIOBroker(99)).to.equal(undefined);
    });

    it('map: values are compared as strings, so true and "true" (and 1 and "1") are equivalent', () => {
        const c = conv("map", {
            mappings: [
                { left: true, right: 0 },
                { left: 1, right: "one" },
            ],
        });
        expect(c.toHomeKit("true")).to.equal(0);
        expect(c.toHomeKit("1")).to.equal("one");
        expect(c.toIOBroker("0")).to.equal(true);
    });

    it("round", () => {
        const c = conv("round");
        expect(c.toHomeKit(2.4)).to.equal(2);
        expect(c.toHomeKit("2.5")).to.equal(3);
        expect(c.toHomeKit(-2.5)).to.equal(-2);
        expect(c.toIOBroker(7.7)).to.equal(8);
    });

    it("invert (boolean negation of the truthiness)", () => {
        const c = conv("invert");
        expect(c.toHomeKit(true)).to.equal(false);
        expect(c.toHomeKit(1)).to.equal(false);
        expect(c.toHomeKit(0)).to.equal(true);
        expect(c.toHomeKit("")).to.equal(true);
        expect(c.toIOBroker(false)).to.equal(true);
    });

    it("script", () => {
        const c = conv("script", { toHomeKit: "return value === 'an';", toIOBroker: "return value ? 'an' : 'aus';" });
        expect(c.toHomeKit("an")).to.equal(true);
        expect(c.toHomeKit("aus")).to.equal(false);
        expect(c.toIOBroker(true)).to.equal("an");
        expect(c.toIOBroker(false)).to.equal("aus");
    });

    it("HomematicDirectionToHomekitPositionState", () => {
        const c = conv("HomematicDirectionToHomekitPositionState");
        const P = Characteristic.PositionState;
        expect([0, 1, 2, 3, undefined, "1"].map(v => c.toHomeKit(v))).to.deep.equal([
            P.STOPPED,
            P.INCREASING,
            P.DECREASING,
            P.STOPPED,
            P.STOPPED,
            P.INCREASING,
        ]);
        expect([P.STOPPED, P.INCREASING, P.DECREASING, 9].map(v => c.toIOBroker(v))).to.deep.equal([0, 1, 2, 0]);
    });

    for (const name of [
        "HomematicControlModeToHomekitHeathingCoolingState",
        "HomematicControlModeToHomekitHeatingCoolingState",
    ]) {
        it(name, () => {
            const c = conv(name);
            const T = Characteristic.TargetHeatingCoolingState;
            expect([0, 1, 2, 3, 4, undefined].map(v => c.toHomeKit(v))).to.deep.equal([
                T.AUTO,
                T.HEAT,
                T.HEAT,
                T.HEAT,
                T.OFF,
                undefined,
            ]);
            expect([T.OFF, T.HEAT, T.COOL, T.AUTO].map(v => c.toIOBroker(v))).to.deep.equal([0, 1, 0, 0]);
        });
    }
});

describe("Homematic valve level conversion", () => {
    const T = Characteristic.CurrentHeatingCoolingState;
    const id = "HomematicValveLevelToHomekitHeatingCoolingState";
    const script = { toHomeKit: "return value > 0 ? 1 : 0;", toIOBroker: "return value;" };

    it("maps level > 0 to HEAT and everything else to OFF, on the 0..1 and the 0..100 scale", () => {
        const c = conv(id);
        expect([0, 0.0001, 0.5, 1, 100, 99.9, -1].map(v => c.toHomeKit(v))).to.deep.equal([
            T.OFF,
            T.HEAT,
            T.HEAT,
            T.HEAT,
            T.HEAT,
            T.HEAT,
            T.OFF,
        ]);
        expect(["0", "0.2", "100", "", "abc", " "].map(v => c.toHomeKit(v))).to.deep.equal([
            T.OFF,
            T.HEAT,
            T.HEAT,
            T.OFF,
            T.OFF,
            T.OFF,
        ]);
        expect([null, undefined, NaN, true, false].map(v => c.toHomeKit(v))).to.deep.equal([
            T.OFF,
            T.OFF,
            T.OFF,
            T.HEAT,
            T.OFF,
        ]);
    });

    it("is read-only: toIOBroker hands the value through like the script did", () => {
        const c = conv(id);
        expect([0, 1, "x", null].map(v => c.toIOBroker(v))).to.deep.equal([0, 1, "x", null]);
    });

    it("evaluates exactly like the stored script it replaces", () => {
        const a = conv(id);
        const b = conv("script", script);
        for (const v of [0, 0.0001, 0.5, 1, 100, -3, "0", "0.5", "100", "", "abc", null, undefined, NaN, true, false]) {
            expect(a.toHomeKit(v), String(v)).to.equal(b.toHomeKit(v));
            expect(a.toIOBroker(v), String(v)).to.deep.equal(b.toIOBroker(v));
        }
    });

    it("existing configs with the script conversion keep working unchanged", () => {
        const c = conv("script", script);
        expect(c).to.be.instanceOf(TIoBrokerConversion_Script);
        expect([0, 0.3, 1, 100, null, "abc"].map(v => c.toHomeKit(v))).to.deep.equal([0, 1, 1, 1, 0, 0]);
    });
});

describe("inOut parameter parsing", () => {
    it("MultiState: string -> single readState", () => {
        expect(TIoBrokerInOutFunction_MultiState.parseParameters("a.b.c")).to.deep.equal([{ readState: "a.b.c" }]);
    });

    it("MultiState: array keeps only objects with readState (plain strings in an array are dropped)", () => {
        const p = [
            { readState: "a", writeState: "b" },
            "plain.string",
            { other: 1 },
            null,
            { readState: "c", onlyAcknowledged: true },
        ];
        expect(TIoBrokerInOutFunction_MultiState.parseParameters(p)).to.deep.equal([
            { readState: "a", writeState: "b" },
            { readState: "c", onlyAcknowledged: true },
        ]);
        expect(TIoBrokerInOutFunction_MultiState.parseParameters(["a", "b"])).to.deep.equal([]);
    });

    it("MultiState: anything else -> undefined; instance subscribes to every readState", () => {
        expect(TIoBrokerInOutFunction_MultiState.parseParameters(42)).to.equal(undefined);
        expect(TIoBrokerInOutFunction_MultiState.parseParameters({ readState: "a" })).to.equal(undefined);
        const f: any = io("ioBroker.MultiState", [{ readState: "a" }, { readState: "b" }]);
        expect(f.subscriptionRequests.map((r: ISubscriptionRequest) => r.subscriptionIdentifier)).to.deep.equal([
            "a",
            "b",
        ]);
    });

    it("Homematic covering: single string -> implicit .WORKING sibling", () => {
        const f: any = io("ioBroker.homematic.WindowCovering.TargetPosition", "hm-rpc.0.ABC.3.LEVEL");
        expect(f).to.be.instanceOf(TIoBrokerInOutFunction_HomematicWindowCovering_TargetPosition);
        expect(f.stateName).to.equal("hm-rpc.0.ABC.3.LEVEL");
        expect(f.workingItem).to.equal("hm-rpc.0.ABC.3.WORKING");
        expect(f.subscriptionRequests.map((r: ISubscriptionRequest) => r.subscriptionIdentifier)).to.deep.equal([
            "hm-rpc.0.ABC.3.LEVEL",
            "hm-rpc.0.ABC.3.WORKING",
        ]);
    });

    it("Homematic covering: [state, working] array; extra entries ignored; first entry only -> implicit", () => {
        const f: any = io("ioBroker.homematic.WindowCovering.TargetPosition", ["x.LEVEL", "y.BUSY", "z"]);
        expect(f.stateName).to.equal("x.LEVEL");
        expect(f.workingItem).to.equal("y.BUSY");
        const g: any = io("ioBroker.homematic.WindowCovering.TargetPosition", ["x.y.LEVEL"]);
        expect(g.workingItem).to.equal("x.y.WORKING");
    });

    it("Homematic covering: empty array / other types -> undefined", () => {
        expect(io("ioBroker.homematic.WindowCovering.TargetPosition", [])).to.equal(undefined);
        expect(io("ioBroker.homematic.WindowCovering.TargetPosition", 5)).to.equal(undefined);
        expect(io("ioBroker.homematic.WindowCovering.TargetPosition", { a: 1 })).to.equal(undefined);
    });

    it("Homematic dimmer: object with levelState is required (On and Brightness)", () => {
        const on: any = io("ioBroker.homematic.Dimmer.On", {
            levelState: "hm.LEVEL",
            restoreToPreviousLevel: true,
            defaultSwitchOnLevel: 100,
        });
        expect(on.parameters).to.deep.equal({
            levelState: "hm.LEVEL",
            restoreToPreviousLevel: true,
            defaultSwitchOnLevel: 100,
        });
        expect(on.subscriptionRequests.map((r: ISubscriptionRequest) => r.subscriptionIdentifier)).to.deep.equal([
            "hm.LEVEL",
        ]);
        const br: any = io("ioBroker.homematic.Dimmer.Brightness", { levelState: "hm.LEVEL" });
        expect(br.parameters).to.deep.equal({ levelState: "hm.LEVEL" });
        expect(io("ioBroker.homematic.Dimmer.On", "hm.LEVEL")).to.equal(undefined);
        expect(io("ioBroker.homematic.Dimmer.Brightness", { state: "x" })).to.equal(undefined);
        expect(io("ioBroker.homematic.Dimmer.On", null)).to.equal(undefined);
    });

    it("Homematic dimmer: a missing state (null/undefined) does not throw, warns once per state and keeps working afterwards", () => {
        for (const name of ["ioBroker.homematic.Dimmer.On", "ioBroker.homematic.Dimmer.Brightness"]) {
            const f: any = io(name, { levelState: "hm.LEVEL" });
            const warn = sinon.spy();
            f.log = { debug: () => undefined, info: () => undefined, warn, error: () => undefined };
            const got: any[] = [];
            expect(() => f.subscriptionEvent("hm.LEVEL", null, (v: unknown) => got.push(v))).to.not.throw();
            expect(() => f.subscriptionEvent("hm.LEVEL", undefined, (v: unknown) => got.push(v))).to.not.throw();
            expect(() => f.subscriptionEvent("hm.LEVEL", null, (v: unknown) => got.push(v))).to.not.throw();
            expect(warn.callCount).to.equal(1);
            expect(warn.firstCall.args[0]).to.contain("hm.LEVEL");
            expect(got).to.deep.equal([]);
            f.subscriptionEvent("hm.LEVEL", { val: 40, ack: true } as any, (v: unknown) => got.push(v));
            expect(got).to.have.length(1);
            f.subscriptionEvent("hm.LEVEL", null, (v: unknown) => got.push(v));
            expect(warn.callCount).to.equal(2);
        }
    });

    it("const returns its parameters verbatim; State functions need a string", () => {
        let got: any;
        io("const", "abc").fromIOBroker((_e: unknown, v: unknown) => (got = v));
        expect(got).to.equal("abc");
        io("const", { a: 1 }).fromIOBroker((_e: unknown, v: unknown) => (got = v));
        expect(got).to.deep.equal({ a: 1 });
        expect(io("ioBroker.State", "a.b.c")).to.not.equal(undefined);
    });
});
