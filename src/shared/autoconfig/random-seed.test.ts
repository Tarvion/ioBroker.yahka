import { expect } from "chai";
import { describe, it } from "mocha";
import { applyProposals, createEmptyDevice, createRandomSeed, propose, type IProposal, type TApplyResult } from ".";
import { detectAll, loadObjects } from "../../../test/helpers/autoconfig.detect";
import { countedSeed, countingBytes, deepFreeze } from "../../../test/helpers/helpers";

const objects = loadObjects("shelly-plus1-relay");
const proposal = (name: string): IProposal => ({
    ...propose(
        detectAll(objects).flatMap(d => d.controls),
        objects,
    ).find(p => p.key.endsWith("|main"))!,
    name,
});

const native = (devices: any[] = [], ident = "Id"): any => ({
    configVersion: 1,
    bridge: { configType: "bridge", ident, name: ident, devices },
});

function ok(result: TApplyResult) {
    if (result.ok === false) {
        throw new Error(result.error);
    }
    return result;
}

describe("random hapUuidSeed of new devices", () => {
    it('is the bridge identifier plus 8 hex digits, without "_"', () => {
        const seed = createRandomSeed("Yahka-0", length => new Uint8Array(length).fill(0xab), []);
        expect(seed).to.equal("Yahka-0:abababab");
    });

    it("never returns a seed that is in use", () => {
        const random = countingBytes();
        expect(createRandomSeed("Id", random, [countedSeed(1), countedSeed(2)])).to.equal(countedSeed(3));
    });

    it("gives up without a working generator (no fallback)", () => {
        expect(createRandomSeed("Id", undefined, [])).to.equal(undefined);
        expect(
            createRandomSeed(
                "Id",
                () => {
                    throw new Error("no getRandomValues");
                },
                [],
            ),
        ).to.equal(undefined);
        // a generator that only ever repeats itself
        expect(createRandomSeed("Id", length => new Uint8Array(length), [countedSeed(0)])).to.equal(undefined);
    });

    it("an empty device gets one, drawn exactly once", () => {
        const random = countingBytes();
        const res = ok(createEmptyDevice(native(), "Heizung", "", { random }));
        expect(res.added[0].hapUuidSeed).to.equal(countedSeed(1));
        expect(random.calls()).to.equal(1);
    });

    it("several detected devices added at once all get their own", () => {
        const random = countingBytes();
        const input = deepFreeze(native([{ name: "Alt", hapUuidSeed: countedSeed(1) }]));
        const res = ok(applyProposals(input, [proposal("Licht"), proposal("Licht"), proposal("Licht")], { random }));
        expect(res.added.map(d => d.hapUuidSeed)).to.deep.equal([countedSeed(2), countedSeed(3), countedSeed(4)]);
        expect(res.native.bridge!.devices[0]).to.equal(input.bridge.devices[0]);
    });

    it("creating fails with no-secure-random, nothing is added", () => {
        const random = () => {
            throw new Error("no getRandomValues");
        };
        expect(createEmptyDevice(native(), "X", "", { random })).to.deep.equal({
            ok: false,
            error: "no-secure-random",
        });
        expect(applyProposals(native(), [proposal("X")], { random })).to.deep.equal({
            ok: false,
            error: "no-secure-random",
        });
    });
});
