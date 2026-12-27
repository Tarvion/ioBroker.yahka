import { describe, it } from "mocha";
import { expect } from "chai";
import { generateIdent, initializeFreshInstall } from ".";

describe("generateIdent (shared by the backend and the admin)", () => {
    it("keeps the fresh-install format Yahka-<instance>", () => {
        expect(generateIdent(7)).to.equal("Yahka-7");
        const native: any = { bridge: { devices: [] } };
        initializeFreshInstall(native, 7, () => 0.5);
        expect(native.bridge.ident).to.equal(generateIdent(7));
    });
    it("never overwrites an existing ident", () => {
        const native: any = { bridge: { ident: "Mine", devices: [] } };
        initializeFreshInstall(native, 7, () => 0.5);
        expect(native.bridge.ident).to.equal("Mine");
    });
});
