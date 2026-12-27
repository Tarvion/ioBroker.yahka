import { expect } from "chai";
import sinon = require("sinon");
import { MDNSAdvertiser } from "@homebridge/hap-nodejs";
import {
    THomeKitBridge,
    THomeKitIPCamera,
    createFakeFactory,
    createFakeLogger,
    stubHap,
} from "../../test/helpers/helpers";

type Flag = boolean | undefined;
// legacy, ciao -> expected. CIAO wins, then BONJOUR (legacy), otherwise AVAHI.
const table: Array<[Flag, Flag, MDNSAdvertiser]> = [
    [undefined, undefined, MDNSAdvertiser.AVAHI],
    [undefined, false, MDNSAdvertiser.AVAHI],
    [undefined, true, MDNSAdvertiser.CIAO],
    [false, undefined, MDNSAdvertiser.AVAHI],
    [false, false, MDNSAdvertiser.AVAHI],
    [false, true, MDNSAdvertiser.CIAO],
    [true, undefined, MDNSAdvertiser.BONJOUR],
    [true, false, MDNSAdvertiser.BONJOUR],
    [true, true, MDNSAdvertiser.CIAO],
];

const flags = (legacy: Flag, ciao: Flag) => {
    const r: any = {};
    if (legacy !== undefined) {
        r.useLegacyAdvertiser = legacy;
    }
    if (ciao !== undefined) {
        r.useCiaoAdvertiser = ciao;
    }
    return r;
};

describe("advertiser selection", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => (sandbox = sinon.createSandbox()));
    afterEach(() => sandbox.restore());

    const bridgeConfig = (extra: any, devices: any[] = []): any => ({
        configType: "bridge",
        ident: "Yahka-0",
        name: "Yahka-0",
        manufacturer: "",
        model: "",
        serial: "",
        firmware: "",
        username: "3c:a1:7e:52:0b:d4",
        pincode: "123-45-678",
        port: 0,
        interface: "",
        verboseLogging: false,
        devices,
        ...extra,
    });

    it("has the documented advertiser enum values", () => {
        expect(MDNSAdvertiser.CIAO).to.be.a("string");
        expect(new Set([MDNSAdvertiser.AVAHI, MDNSAdvertiser.BONJOUR, MDNSAdvertiser.CIAO]).size).to.equal(3);
    });

    for (const [legacy, ciao, expected] of table) {
        const label = `legacy=${legacy} ciao=${ciao} -> ${expected}`;

        it(`bridge: ${label}`, () => {
            const hap = stubHap(sandbox);
            new THomeKitBridge(bridgeConfig(flags(legacy, ciao)), createFakeFactory(), createFakeLogger());
            expect(hap.published).to.have.length(1);
            expect(hap.published[0].info.advertiser).to.equal(expected);
        });

        it(`own device: ${label}`, () => {
            const hap = stubHap(sandbox);
            const device = {
                configType: "customdevice",
                enabled: true,
                name: "Own",
                category: 8,
                manufacturer: "",
                model: "",
                serial: "",
                firmware: "",
                availableState: "",
                publishAsOwnDevice: true,
                username: "aa:bb:cc:dd:ee:02",
                pincode: "234-56-789",
                port: 0,
                interface: "",
                services: [],
                ...flags(legacy, ciao),
            };
            new THomeKitBridge(bridgeConfig({}, [device]), createFakeFactory(), createFakeLogger());
            expect(hap.published).to.have.length(2);
            expect(hap.published[1].info.advertiser).to.equal(expected);
        });

        it(`camera: ${label}`, () => {
            const hap = stubHap(sandbox);
            const cam: any = bridgeConfig({
                configType: "ipcamera",
                enabled: true,
                ident: "",
                name: "Cam",
                username: "a2:4f:19:c7:3e:88",
                source: "rtsp://x",
                codec: "libx264",
                maxWidth: 1280,
                maxHeight: 720,
                maxFPS: 30,
                ffmpegCommandLine: { stream: [], streamAudio: [], snapshot: [] },
                services: [],
                ...flags(legacy, ciao),
            });
            new THomeKitIPCamera(cam, createFakeFactory(), createFakeLogger());
            expect(hap.published).to.have.length(1);
            expect(hap.published[0].info.advertiser).to.equal(expected);
        });
    }

    it('bind: bridge and camera map "" to undefined, own devices pass interface through unchanged (quirk)', () => {
        const hap = stubHap(sandbox);
        const device = {
            configType: "customdevice",
            enabled: true,
            name: "Own",
            category: 8,
            manufacturer: "",
            model: "",
            serial: "",
            firmware: "",
            availableState: "",
            publishAsOwnDevice: true,
            username: "aa:bb:cc:dd:ee:02",
            pincode: "234-56-789",
            port: 0,
            interface: "",
            services: [],
        };
        new THomeKitBridge(bridgeConfig({}, [device]), createFakeFactory(), createFakeLogger());
        expect(hap.published[0].info.bind).to.equal(undefined);
        expect(hap.published[1].info.bind).to.equal("");
    });

    it("bind: a non-empty interface is passed on for bridge, own device and camera", () => {
        const hap = stubHap(sandbox);
        const device = {
            configType: "customdevice",
            enabled: true,
            name: "Own",
            category: 8,
            manufacturer: "",
            model: "",
            serial: "",
            firmware: "",
            availableState: "",
            publishAsOwnDevice: true,
            username: "aa:bb:cc:dd:ee:02",
            pincode: "234-56-789",
            port: 0,
            interface: "192.168.1.10",
            services: [],
        };
        new THomeKitBridge(
            bridgeConfig({ interface: "192.168.1.10" }, [device]),
            createFakeFactory(),
            createFakeLogger(),
        );
        const cam: any = bridgeConfig({
            configType: "ipcamera",
            enabled: true,
            ident: "",
            name: "Cam",
            username: "a2:4f:19:c7:3e:88",
            interface: "192.168.1.10",
            source: "rtsp://x",
            codec: "libx264",
            maxWidth: 1280,
            maxHeight: 720,
            maxFPS: 30,
            ffmpegCommandLine: { stream: [], streamAudio: [], snapshot: [] },
            services: [],
        });
        new THomeKitIPCamera(cam, createFakeFactory(), createFakeLogger());
        expect(hap.published.map(p => p.info.bind)).to.deep.equal(["192.168.1.10", "192.168.1.10", "192.168.1.10"]);
    });

    describe("v1 read rule at runtime", () => {
        it("matching enum and flags: the enum is used", () => {
            const hap = stubHap(sandbox);
            new THomeKitBridge(
                bridgeConfig({ advertiser: "ciao", useCiaoAdvertiser: true, useLegacyAdvertiser: false }),
                createFakeFactory(),
                createFakeLogger(),
            );
            expect(hap.published[0].info.advertiser).to.equal(MDNSAdvertiser.CIAO);
        });

        it("flags edited by an older version win and a warning is logged", () => {
            const hap = stubHap(sandbox);
            const logger = createFakeLogger();
            new THomeKitBridge(
                bridgeConfig({ advertiser: "ciao", useCiaoAdvertiser: false, useLegacyAdvertiser: true }),
                createFakeFactory(),
                logger,
            );
            expect(hap.published[0].info.advertiser).to.equal(MDNSAdvertiser.BONJOUR);
            expect(logger.messages.warn.some(m => /flags were changed by an older yahka version/.test(m))).to.equal(
                true,
            );
        });

        it("resolved maps to MDNSAdvertiser.RESOLVED without a warning", () => {
            const hap = stubHap(sandbox);
            const logger = createFakeLogger();
            new THomeKitBridge(
                bridgeConfig({ advertiser: "resolved", useCiaoAdvertiser: false, useLegacyAdvertiser: false }),
                createFakeFactory(),
                logger,
            );
            expect(hap.published[0].info.advertiser).to.equal(MDNSAdvertiser.RESOLVED);
            expect(logger.messages.warn).to.deep.equal([]);
        });
    });
});
