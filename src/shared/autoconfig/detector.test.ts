import { expect } from "chai";
import { detectAll, loadObjects } from "../../../test/helpers/autoconfig.detect";

const stateOf = (controls: any[], type: string, name: string): string | undefined =>
    controls.find(c => c.type === type)?.states.find((s: any) => s.name === name)?.id || undefined;

describe("autoconfig: what the detector finds", () => {
    const first = (name: string) => detectAll(loadObjects(name))[0].controls;

    it("expected types", () => {
        expect(first("hmip-etrv-2").map((c: { type: string }) => c.type)).to.include("thermostat");
        expect(first("hmip-broll").map((c: { type: string }) => c.type)).to.include("blind");
        expect(first("shelly-gen1-25-roller").map((c: { type: string }) => c.type)).to.include("blind");
        expect(first("shelly-plus2pm-cover").map((c: { type: string }) => c.type)).to.include("blind");
        expect(first("shelly-plus1-relay").map((c: { type: string }) => c.type)).to.include("socket");
        expect(first("hm-cc-rt-dn").map((c: { type: string }) => c.type)).to.include("thermostat");
    });

    it("RT-DN: SET is SET_TEMPERATURE, not MANU_MODE", () => {
        expect(stateOf(first("hm-cc-rt-dn"), "thermostat", "SET")).to.match(/\.SET_TEMPERATURE$/);
    });
});
