import { afterEach, beforeEach, describe, it } from "mocha";
import { expect } from "chai";
import sinon = require("sinon");
import debug from "debug";
import * as fs from "node:fs";
import { join } from "node:path";
import { accessoryInfoFileName } from "./lib/preflight";
import {
    TIOBrokerAdapter,
    createAdapterMock,
    loadFixture,
    makeTempDir,
    startAdapter,
    stubHap,
} from "../test/helpers/helpers";

describe("adapter startup: migration, backup, guards", () => {
    let sandbox: sinon.SinonSandbox;
    let originalDebugLog: any;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        originalDebugLog = (debug as any).log;
    });
    afterEach(() => {
        sandbox.restore();
        (debug as any).log = originalDebugLog;
    });

    /** fixture d without its devices that need real states in the mock ioBroker */
    const fixtureD = () => {
        const config = loadFixture("d-legacy-edge");
        config.bridge.devices.forEach((d: any) => (d.services = []));
        return config;
    };

    it("v0 config: backup (deep-equals the input) and hapdata snapshot first, then one full write of v1", async () => {
        const hap = stubHap(sandbox);
        const dataDir = makeTempDir();
        fs.mkdirSync(join(dataDir, "yahka.0.hapdata"), { recursive: true });
        fs.writeFileSync(join(dataDir, "yahka.0.hapdata", "AccessoryInfo.AABBCCDDEE01.json"), '{"displayName":"keep"}');
        const config = fixtureD();
        const input = JSON.parse(JSON.stringify(config));
        const { set, persisted } = await startAdapter(config, dataDir);

        const backupDir = join(dataDir, "yahka.0", "backups");
        const backups = fs.readdirSync(backupDir);
        const nativeBackup = backups.filter(n => /^native\.v0\..*\.json$/.test(n));
        expect(nativeBackup).to.have.length(1);
        expect(JSON.parse(fs.readFileSync(join(backupDir, nativeBackup[0]), "utf8"))).to.deep.equal(input);
        const snapshot = backups.filter(n => n.startsWith("hapdata.v0."));
        expect(snapshot).to.have.length(1);
        expect(fs.readFileSync(join(backupDir, snapshot[0], "AccessoryInfo.AABBCCDDEE01.json"), "utf8")).to.equal(
            '{"displayName":"keep"}',
        );

        expect(set.calledOnce).to.equal(true);
        expect(persisted().configVersion).to.equal(1);
        expect(persisted().bridge.devices.map((d: any) => d.hapUuidSeed)).to.deep.equal([
            "Yahka-0:Lampe",
            "Yahka-0:Lampe_1",
            undefined,
            undefined,
        ]);
        expect(hap.published.map(p => p.info.advertiser)).to.deep.equal(["bonjour-hap", "ciao"]);
    });

    describe("hapdata snapshot when native is already v1 (migrated in the admin UI)", () => {
        const hapFile = "AccessoryInfo.AABBCCDDEE01.json";
        const v1Config = () => loadFixture("b-typical-bridge", "v1.expected");
        const snapshotsOf = (dataDir: string) => {
            const backupDir = join(dataDir, "yahka.0", "backups");
            return fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter(n => n.startsWith("hapdata.v")) : [];
        };
        const fillHap = (dataDir: string) => {
            fs.mkdirSync(join(dataDir, "yahka.0.hapdata"), { recursive: true });
            fs.writeFileSync(join(dataDir, "yahka.0.hapdata", hapFile), '{"displayName":"keep"}');
        };

        it("v1 without any snapshot: one snapshot, named after the running version, native untouched", async () => {
            stubHap(sandbox);
            const dataDir = makeTempDir();
            fillHap(dataDir);
            const { set } = await startAdapter(v1Config(), dataDir);
            const snaps = snapshotsOf(dataDir);
            expect(snaps).to.have.length(1);
            expect(snaps[0]).to.match(/^hapdata\.v1\./);
            expect(fs.readFileSync(join(dataDir, "yahka.0", "backups", snaps[0], hapFile), "utf8")).to.equal(
                '{"displayName":"keep"}',
            );
            expect(set.called).to.equal(false);
        });

        it("v1 with an existing snapshot: none is added", async () => {
            stubHap(sandbox);
            const dataDir = makeTempDir();
            fillHap(dataDir);
            fs.mkdirSync(join(dataDir, "yahka.0", "backups", "hapdata.v0.2020-01-01T00-00-00-000Z"), {
                recursive: true,
            });
            await startAdapter(v1Config(), dataDir);
            expect(snapshotsOf(dataDir)).to.deep.equal(["hapdata.v0.2020-01-01T00-00-00-000Z"]);
        });

        it("v1 without hapdata dir or with an empty one: no snapshot, no error", async () => {
            stubHap(sandbox);
            const dataDir = makeTempDir();
            const first = await startAdapter(v1Config(), dataDir);
            expect(snapshotsOf(dataDir)).to.have.length(0);
            const logged = [...first.adapter.log.warn.args, ...first.adapter.log.error.args].map((a: any[]) =>
                String(a[0]),
            );
            expect(logged.filter((m: string) => /snapshot/i.test(m))).to.deep.equal([]);
            sandbox.restore();
            stubHap((sandbox = sinon.createSandbox()));
            const emptyDir = makeTempDir();
            fs.mkdirSync(join(emptyDir, "yahka.0.hapdata"), { recursive: true });
            await startAdapter(v1Config(), emptyDir);
            expect(snapshotsOf(emptyDir)).to.have.length(0);
        });

        it("fresh install: no snapshot even if the hapdata dir has leftovers", async () => {
            stubHap(sandbox);
            const dataDir = makeTempDir();
            fillHap(dataDir);
            await startAdapter({ firstTimeInitialized: false, bridge: { devices: [] } }, dataDir);
            expect(snapshotsOf(dataDir)).to.have.length(0);
        });

        it("v0 migration run: exactly one snapshot (unchanged behavior, named v0)", async () => {
            stubHap(sandbox);
            const dataDir = makeTempDir();
            fillHap(dataDir);
            await startAdapter(fixtureD(), dataDir);
            const snaps = snapshotsOf(dataDir);
            expect(snaps).to.have.length(1);
            expect(snaps[0]).to.match(/^hapdata\.v0\./);
        });
    });

    it("v0 config with a repeated service type and no subType (validation error) still migrates, with backup and write", async () => {
        stubHap(sandbox);
        const dataDir = makeTempDir();
        const config = fixtureD();
        const mkSvc = (name: string) => ({ name, type: "Lightbulb", subType: "", characteristics: [] });
        config.bridge.devices[0].services = [mkSvc("One"), mkSvc("Two")];
        const input = JSON.parse(JSON.stringify(config));
        const { set, persisted } = await startAdapter(config, dataDir);
        const backups = fs
            .readdirSync(join(dataDir, "yahka.0", "backups"))
            .filter(n => /^native\.v0\..*\.json$/.test(n));
        expect(backups).to.have.length(1);
        expect(JSON.parse(fs.readFileSync(join(dataDir, "yahka.0", "backups", backups[0]), "utf8"))).to.deep.equal(
            input,
        );
        expect(set.calledOnce).to.equal(true);
        expect(persisted().configVersion).to.equal(1);
    });

    it("second start on the migrated config: no new backup, no native write", async () => {
        stubHap(sandbox);
        const dataDir = makeTempDir();
        const first = await startAdapter(fixtureD(), dataDir);
        const migrated = first.persisted();
        const backupDir = join(dataDir, "yahka.0", "backups");
        const before = fs.readdirSync(backupDir);
        sandbox.restore();
        stubHap((sandbox = sinon.createSandbox()));
        const second = await startAdapter(JSON.parse(JSON.stringify(migrated)), dataDir);
        expect(second.set.called).to.equal(false);
        expect(fs.readdirSync(backupDir)).to.deep.equal(before);
    });

    it("future version: error, nothing published, nothing written", async () => {
        const hap = stubHap(sandbox);
        const dataDir = makeTempDir();
        const config = { ...loadFixture("b-typical-bridge", "v1.expected"), configVersion: 2 };
        const { set, adapter } = await startAdapter(config, dataDir);
        expect(hap.published).to.have.length(0);
        expect(set.called).to.equal(false);
        expect(fs.existsSync(join(dataDir, "yahka.0"))).to.equal(false);
        expect((adapter as any).log.error.called).to.equal(true);
    });

    it("backup failure: the migrated config is used in memory only and NOT written", async () => {
        const hap = stubHap(sandbox);
        const dataDir = makeTempDir();
        fs.writeFileSync(join(dataDir, "yahka.0"), "a file, so the backup directory cannot be created");
        const { set } = await startAdapter(fixtureD(), dataDir);
        expect(set.called).to.equal(false);
        expect(hap.published).to.have.length(2);
    });

    it("preflight: an unusable persist file blocks only that accessory", async function () {
        if (typeof process.getuid === "function" && process.getuid() === 0) {
            this.skip();
        }
        const hap = stubHap(sandbox);
        const dataDir = makeTempDir();
        fs.mkdirSync(join(dataDir, "yahka.0.hapdata"), { recursive: true });
        const file = join(dataDir, "yahka.0.hapdata", accessoryInfoFileName("aa:bb:cc:dd:ee:02"));
        fs.writeFileSync(file, "{}");
        fs.chmodSync(file, 0o000);
        try {
            await startAdapter(fixtureD(), dataDir);
        } finally {
            fs.chmodSync(file, 0o600);
        }
        expect(hap.published.map(p => p.info.username)).to.deep.equal(["aa:bb:cc:dd:ee:01"]);
    });

    it("migrated config uses the pinned seeds: UUIDs and names are unchanged by a rename of another device", async () => {
        const hap = stubHap(sandbox);
        const config = fixtureD();
        const first = await startAdapter(config, makeTempDir());
        const migrated = first.persisted();
        // delete the first "Lampe": with legacy derivation the second one would drop its "_1" suffix and change UUID
        migrated.bridge.devices.splice(0, 1);
        sandbox.restore();
        const hap2 = stubHap((sandbox = sinon.createSandbox()));
        await startAdapter(migrated, makeTempDir());
        const names = (hap.published[0].accessory as any).bridgedAccessories.map((a: any) => [a.displayName, a.UUID]);
        const names2 = (hap2.published[0].accessory as any).bridgedAccessories.map((a: any) => [a.displayName, a.UUID]);
        expect(names2).to.deep.equal([names[1]]);
    });

    it("backup failure also blocks the fresh-fill write (nothing is persisted)", async () => {
        stubHap(sandbox);
        const dataDir = makeTempDir();
        fs.writeFileSync(join(dataDir, "yahka.0"), "a file, so the backup directory cannot be created");
        const config = fixtureD();
        config.firstTimeInitialized = false; // v0, not fresh (has a username), backup fails, fill would run
        const { set } = await startAdapter(config, dataDir);
        expect(set.called).to.equal(false);
    });

    it("skips the write when the stored config changed since startup", async () => {
        stubHap(sandbox);
        const config = fixtureD();
        const mock = createAdapterMock(config);
        mock.get.callsFake(() =>
            Promise.resolve({
                _id: "system.adapter.yahka.0",
                type: "instance",
                common: {},
                native: { ...config, configVersion: 1 },
            }),
        );
        new TIOBrokerAdapter(mock.adapter as any, makeTempDir());
        await (mock.adapter as any).readyHandler();
        expect(mock.set.called).to.equal(false);
        expect(
            (mock.adapter as any).log.warn
                .getCalls()
                .some((c: any) => /changed while yahka was starting/.test(String(c.args[0]))),
        ).to.equal(true);
    });

    it("preflight also covers IdentifierCache files (corrupt copy kept)", async () => {
        const hap = stubHap(sandbox);
        const dataDir = makeTempDir();
        fs.mkdirSync(join(dataDir, "yahka.0.hapdata"), { recursive: true });
        fs.writeFileSync(join(dataDir, "yahka.0.hapdata", "IdentifierCache.AABBCCDDEE01.json"), "{bad");
        await startAdapter(fixtureD(), dataDir);
        expect(
            fs
                .readdirSync(join(dataDir, "yahka.0", "backups"))
                .some(n => n.startsWith("IdentifierCache.AABBCCDDEE01.json.corrupt-")),
        ).to.equal(true);
        expect(hap.published).to.have.length(2);
    });
});

describe("adapter state forwarding", () => {
    it("a throwing binding does not stop the next one and is logged as an error", () => {
        const { adapter } = createAdapterMock({});
        const a: any = new TIOBrokerAdapter(adapter as any, makeTempDir());
        const error = sinon.spy();
        a.adapter.log.error = error;
        const calls: string[] = [];
        a.stateToEventMap.set("x.y", [
            () => {
                throw new Error("boom");
            },
            () => calls.push("second"),
        ]);
        expect(() => a.handleState("x.y", { val: 1, ack: true })).to.not.throw();
        expect(calls).to.deep.equal(["second"]);
        expect(error.calledOnce).to.equal(true);
        expect(error.firstCall.args[0]).to.contain("x.y").and.to.contain("boom");
    });
});
