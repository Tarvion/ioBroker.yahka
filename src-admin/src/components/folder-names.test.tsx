// The "folder names in the device name" switch: the editor shows the name HomeKit is going to get.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import BridgeTab from "./BridgeTab";
import CameraList from "./CameraList";
import DeviceTree from "./DeviceTree";
import { makeHost, selectEntry } from "../../test/harness";
import { fixture } from "../../test/helpers";

afterEach(cleanup);

const read = (p: string): any => JSON.parse(readFileSync(resolve(import.meta.dirname, p), "utf8"));

/** the same cases as the backend test */
const CASES: { title: string; folder: unknown; name: string; expected: string }[] = read(
    "../../../test/fixtures/folder-name-cases.json",
);

const device = (name: string, extra: Record<string, unknown> = {}): any => ({
    configType: "customdevice",
    enabled: true,
    name,
    category: 8,
    services: [],
    ...extra,
});

/** `on` undefined: the key is missing */
function open(devices: any[], ...switches: unknown[]) {
    const on = switches.length === 0 ? true : switches[0];
    const data: any = fixture("b-typical-bridge.v1.expected");
    data.bridge.devices = devices;
    data.cameras = [];
    if (on !== undefined) {
        data.bridge.folderNamesInHomeKit = on;
    }
    const host = makeHost(DeviceTree, "bridge.devices", data);
    return { ...host, ...render(<host.Host />) };
}

const preview = (): string | null => screen.queryByTestId("yahka-homekit-name")?.textContent ?? null;
const nameField = (): HTMLElement => screen.getByTestId("yahka-name");
const rename = (value: string): void => {
    fireEvent.change(nameField(), { target: { value } });
};

describe("name in HomeKit", () => {
    for (const c of CASES) {
        it(`shows what the bridge sends: ${c.title}`, () => {
            open([device(c.name, { groupString: c.folder, hapUuidSeed: "yahka-random-1" })]);
            selectEntry(c.name);
            expect(preview()).toBe(`Name in HomeKit: ${c.expected}`);
        });
    }

    it("follows the typing and keeps a namesake suffix", () => {
        const { handle } = open([device("Licht", { groupString: "EG" }), device("Licht", { groupString: "OG" })]);
        // EG comes first in the tree, so the second entry is the one in OG
        fireEvent.click(within(screen.getAllByTestId("yahka-entry")[1]).getAllByRole("button")[0]);
        expect(preview()).toBe("Name in HomeKit: OG / Licht_1");
        rename("Lampe");
        expect(preview()).toBe("Name in HomeKit: OG / Lampe");
        rename("");
        expect(preview()).toBeNull();
        rename("Flur 💡");
        expect(preview()).toBe("Name in HomeKit: OG / Flur");
        expect(handle.current().bridge.folderNamesInHomeKit).toBe(true);
    });

    it("follows the folder", () => {
        const Tab = DeviceTree;
        const data: any = fixture("b-typical-bridge.v1.expected");
        data.bridge.devices = [device("Licht", { groupString: "EG/Bad" })];
        data.bridge.folderNamesInHomeKit = true;
        const props = { attr: "bridge.devices", onChange: () => undefined, onError: () => undefined } as any;
        const view = render(
            <Tab
                {...props}
                data={data}
            />,
        );
        selectEntry("Licht");
        expect(preview()).toBe("Name in HomeKit: EG / Bad / Licht");
        const moved = structuredClone(data);
        moved.bridge.devices[0].groupString = "OG";
        view.rerender(
            <Tab
                {...props}
                data={moved}
            />,
        );
        selectEntry("Licht");
        expect(preview()).toBe("Name in HomeKit: OG / Licht");
    });

    it("says that an own device gets no folder names", () => {
        open([device("Solo", { publishAsOwnDevice: true, username: "AA:BB:CC:DD:EE:0F", pincode: "123-45-678" })]);
        selectEntry("Solo");
        expect(preview()).toBe("No folder names here: HomeKit gets only the name of an own device.");
    });

    it("says the same for a camera", () => {
        const data: any = fixture("c-camera.v1.expected");
        data.bridge.folderNamesInHomeKit = true;
        data.cameras[0].groupString = "";
        const host = makeHost(CameraList, "cameras", data);
        render(<host.Host />);
        selectEntry(data.cameras[0].name);
        expect(preview()).toBe("No folder names here: HomeKit gets only the name of a camera.");
    });

    it.each([undefined, false, "true", 1])("shows nothing while the switch is %s", on => {
        open([device("Licht"), device("Solo", { publishAsOwnDevice: true })], on);
        selectEntry("Licht");
        expect(preview()).toBeNull();
        selectEntry("Solo");
        expect(preview()).toBeNull();
    });

    it("keeps the switch when a device is edited", () => {
        const { handle } = open([device("Licht")]);
        selectEntry("Licht");
        rename("Lampe");
        expect(handle.save().bridge.folderNamesInHomeKit).toBe(true);
    });
});

describe("the switch on the Bridge tab", () => {
    const label = "Use folder names in the device name";
    const open = (configVersion = 1) => {
        const native = { bridge: { name: "B", devices: [] }, cameras: [], configVersion };
        const { Host, handle } = makeHost(BridgeTab, "", native);
        render(<Host />);
        return { handle, box: screen.getByRole<HTMLInputElement>("checkbox", { name: label }) };
    };

    it("is a checkbox that is off without writing a default", () => {
        const { handle, box } = open();
        expect([box.checked, box.disabled]).toEqual([false, false]);
        expect(handle.onChange).not.toHaveBeenCalled();
        fireEvent.click(box);
        expect(handle.current().bridge.folderNamesInHomeKit).toBe(true);
    });

    it("is disabled until the config is migrated", () => {
        expect(open(0).box.disabled).toBe(true);
    });

    it("has a label and a help text in German", () => {
        const de = read("../i18n/de.json");
        const en = read("../i18n/en.json");
        const help = Object.keys(en).find(key => key.startsWith("Puts your folder names"))!;
        expect(de[label]).toBe("Ordnernamen im Gerätenamen verwenden");
        expect(de[help]).toContain(
            "Geräte, die schon in der Home-App sind, behalten dort vielleicht ihren alten Namen.",
        );
        expect(de[help]).not.toMatch(/\bSie\b|Raum/);
    });
});
