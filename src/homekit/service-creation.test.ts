import assert from "node:assert/strict";
import { Accessory, Service, uuid } from "@homebridge/hap-nodejs";
import { createFakeLogger } from "../../test/helpers/helpers";
import { getOrCreateService, ServiceConfigError } from "./service-creation";

const config = (type: string, subType = ""): never => ({ type, subType, name: "S", characteristics: [] }) as never;
const accessory = (): Accessory => new Accessory("A", uuid.generate("service-creation"));

describe("service creation", () => {
    it("renames an old service type in the configuration", () => {
        const serviceConfig = { type: "BatteryService", subType: "", name: "S" } as never;
        const created = getOrCreateService(accessory(), serviceConfig, createFakeLogger(), "A");
        assert.equal(created?.hapService.UUID, Service.Battery.UUID);
        assert.equal((serviceConfig as { type: string }).type, "Battery");
    });

    it("leaves out a removed type with a warning", () => {
        const logger = createFakeLogger();
        assert.equal(getOrCreateService(accessory(), config("BridgingState"), logger, "A"), undefined);
        assert.match(logger.messages.warn[0], /not supported anymore/);
    });

    it("refuses an unknown type and a second service without its own subtype", () => {
        assert.throws(
            () => getOrCreateService(accessory(), config("Nope"), createFakeLogger(), "A"),
            ServiceConfigError,
        );
        const device = accessory();
        device.addService(new Service.Switch("first", "a"));
        assert.throws(
            () => getOrCreateService(device, config("Switch", ""), createFakeLogger(), "A"),
            /needs a unique subtype/,
        );
        assert.equal(getOrCreateService(device, config("Switch", "b"), createFakeLogger(), "A")?.isNew, true);
        assert.equal(getOrCreateService(device, config("Switch", "a"), createFakeLogger(), "A")?.isNew, false);
    });
});
