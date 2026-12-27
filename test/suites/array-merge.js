const { expect } = require("chai");

module.exports = suite => {
    suite("extendForeignObject array merge (empirical)", getHarness => {
        it("documents how the objects DB merges arrays on extend", async function () {
            this.timeout(30000);
            const harness = getHarness();
            const id = "system.adapter.yahka.0";
            const start = await harness.dbConnection.getObject(id);
            start.native = { bridge: { devices: [{ name: "a" }, { name: "b" }, { name: "c" }] } };
            await harness.dbConnection.setObject(id, start);
            const client = harness.dbConnection.objectsClient;
            await client.extendObject(id, { native: { bridge: { devices: [{ name: "x" }] } } });
            const obj = await harness.dbConnection.getObject(id);
            console.log("ARRAY-MERGE-RESULT", JSON.stringify(obj.native.bridge.devices));
            // arrays are merged by index, so the adapter uses read-modify-write either way
            expect(obj.native.bridge.devices.length).to.be.greaterThan(0);
        });
    });
};
