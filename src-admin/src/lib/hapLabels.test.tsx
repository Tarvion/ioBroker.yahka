// Human HAP labels, info components and the property editors.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import hapDictionaryEn from "../i18n/en.json";
import DeviceTree from "../components/DeviceTree";
import { characteristicLabel, deriveServiceLabel, serviceLabel } from "./hapLabels";
import { hapMeta } from "./hap";
import {
    choose,
    chooseCustomCharacteristic,
    comboByLabel,
    findFunctionEntry,
    flush,
    functionMenuByLabel,
    makeHost,
    openFunctionMenu,
    selectEntry,
    mountCards,
} from "../../test/harness";
import { clone, fixture } from "../../test/helpers";

afterEach(cleanup);

const char = (name: string): HTMLElement => screen.getByTestId(`yahka-char-${name}`);
const open = (name: string, native = fixture("b-typical-bridge.v1.expected")) => {
    const host = makeHost(DeviceTree, "bridge.devices", native);
    render(<host.Host />);
    selectEntry(name);
    mountCards();
    return host.handle;
};
const heating = (handle: ReturnType<typeof open>, chr: string): any =>
    handle.current().bridge.devices[1].services[0].characteristics.find((c: any) => c.name === chr);

describe("labels", () => {
    it("derives service labels from the type", () => {
        expect(deriveServiceLabel("WindowCovering")).toBe("Window Covering");
        expect(deriveServiceLabel("Community: NotificationService")).toBe("Notification Service");
        expect(deriveServiceLabel("NFCAccess")).toBe("NFC Access");
        expect(deriveServiceLabel("WiFiRouter")).toBe("Wi-Fi Router");
        expect(deriveServiceLabel("Fanv2")).toBe("Fan v2");
    });

    it("the English texts match the derivation and the metadata displayName", () => {
        for (const type of Object.keys(hapMeta.services)) {
            expect((hapDictionaryEn as Record<string, string>)[`yahka.hap.svc.${type}`]).toBe(deriveServiceLabel(type));
        }
        for (const [name, def] of Object.entries(hapMeta.characteristics)) {
            expect((hapDictionaryEn as Record<string, string>)[`yahka.hap.chr.${name}`]).toBe(def.displayName);
        }
    });

    it("falls back to the metadata and to the id for unknown names", () => {
        expect(serviceLabel("")).toBe("");
        expect(characteristicLabel("ColorTemperature")).toBe("Color Temperature");
        expect(characteristicLabel("Community: Unknown Thing")).toBe("Unknown Thing");
        expect(characteristicLabel("MyOwn")).toBe("MyOwn");
    });

    it("shows the human label and the stored id in the panel header and the characteristic titles", async () => {
        open("Heizung Bad");
        await flush();
        const header = screen.getAllByTestId("yahka-service")[0];
        expect(within(header).getAllByText(/\[Thermostat\]/).length).toBeGreaterThan(0);
        const title = char("CurrentHeatingCoolingState");
        expect(within(title).getByText("Current Heating Cooling State")).toBeTruthy();
        const star = within(title).getByTestId("yahka-char-required");
        expect(star.textContent).toBe("*");
        expect(star.getAttribute("aria-label")).toBe("Required");
        expect(within(char("Name")).queryByTestId("yahka-char-required")).toBeNull();
        expect(within(title).getByTestId("yahka-char-id").textContent).toBe("CurrentHeatingCoolingState");
        // no repeated id when the label is the id
        expect(within(char("Name")).queryByTestId("yahka-char-id")).toBeNull();
    });

    it("service type and custom characteristic selects offer label and id, and store the id", async () => {
        const handle = open("Garagentor");
        await flush();
        fireEvent.click(screen.getByText("Add Service"));
        const panel = screen.getAllByTestId("yahka-service")[1];
        openFunctionMenu(functionMenuByLabel(panel, "Service Type"));
        const option = findFunctionEntry(/Community: NotificationService/);
        expect(option.textContent).toContain("Notification Service");
        expect(option.textContent).toContain("Community: NotificationService");
        expect(option.textContent).toContain("community");
        fireEvent.click(option);
        expect(handle.current().bridge.devices[4].services[1].type).toBe("Community: NotificationService");

        chooseCustomCharacteristic(panel, /Consumption/);
        fireEvent.click(within(panel).getByText("Add"));
        const stored = handle.current().bridge.devices[4].services[1].characteristics;
        expect(stored[stored.length - 1]).toEqual({
            name: "Community: Watts",
            enabled: true,
            customCharacteristic: true,
        });
    });

    it("a render without edits writes nothing and keeps every stored id", async () => {
        const native = fixture("b-typical-bridge.v1.expected");
        const handle = open("Heizung Bad", native);
        await flush();
        expect(handle.onChange).not.toHaveBeenCalled();
        expect(handle.save()).toEqual(handle.stored);
    });
});

describe("info", () => {
    it("opens the characteristic dialog generated from the metadata", () => {
        open("Heizung Bad");
        fireEvent.click(
            within(char("TargetHeatingCoolingState")).getByTestId("yahka-info-char-TargetHeatingCoolingState"),
        );
        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByText("Characteristic: Target Heating Cooling State")).toBeTruthy();
        expect(dialog.textContent).toContain("uint8");
        expect(dialog.textContent).toContain("Valid values");
        expect(dialog.textContent).toContain("0 – Off, 1 – Heat, 2 – Cool, 3 – Auto");
        expect(dialog.textContent).toContain("Write: HomeKit may change the value");
        // the accordion did not toggle
        fireEvent.click(within(dialog).getByText("Close"));
    });

    it("opens the service dialog with required and optional characteristics", () => {
        open("Heizung Bad");
        fireEvent.click(screen.getByTestId("yahka-info-service"));
        const dialog = screen.getByRole("dialog");
        expect(dialog.textContent).toContain("Service: Thermostat");
        expect(dialog.textContent).toContain("Required characteristics");
        expect(dialog.textContent).toContain("Current Temperature");
    });
});

describe("permissions editor", () => {
    const openPerms = (): void => {
        fireEvent.mouseDown(comboByLabel(char("TargetHeatingCoolingState"), "Permissions"));
    };
    const perm = (id: string): HTMLElement => {
        if (!screen.queryByRole("listbox")) {
            openPerms();
        }
        return screen.getByTestId(`yahka-perm-TargetHeatingCoolingState-${id}`);
    };
    const checked = (id: string): boolean => perm(id).getAttribute("aria-selected") === "true";

    it("shows the HAP defaults checked and writes the full array on the first change", () => {
        const handle = open("Heizung Bad");
        expect(checked("pr")).toBe(true);
        expect(checked("aa")).toBe(false);
        fireEvent.click(perm("aa"));
        expect(heating(handle, "TargetHeatingCoolingState").properties.perms).toEqual(["ev", "pr", "pw", "aa"]);
        fireEvent.click(perm("pr"));
        expect(heating(handle, "TargetHeatingCoolingState").properties.perms).toEqual(["ev", "pw", "aa"]);
        // the saved native is the full one and differs only in that array
        const saved = handle
            .save()
            .bridge.devices[1].services[0].characteristics.find((c: any) => c.name === "TargetHeatingCoolingState");
        expect(saved.properties).toEqual({ perms: ["ev", "pw", "aa"] });
    });

    it("keeps stored order and unknown permissions", () => {
        const native = clone(fixture("b-typical-bridge.v1.expected"));
        const c = native.bridge!.devices[1].services[0].characteristics.find(
            (x: any) => x.name === "TargetHeatingCoolingState",
        )!;
        c.properties = { perms: ["pw", "future", "pr"], other: 1 };
        const handle = open("Heizung Bad", native);
        expect(checked("future")).toBe(true);
        expect(handle.onChange).not.toHaveBeenCalled();
        fireEvent.click(perm("ev"));
        expect(heating(handle, "TargetHeatingCoolingState").properties).toEqual({
            perms: ["pw", "future", "pr", "ev"],
            other: 1,
        });
        fireEvent.click(perm("future"));
        expect(heating(handle, "TargetHeatingCoolingState").properties.perms).toEqual(["pw", "pr", "ev"]);
    });

    it("shows the chosen permissions as chips in one row and lists all descriptions behind one info button", () => {
        open("Heizung Bad");
        const combo = comboByLabel(char("TargetHeatingCoolingState"), "Permissions");
        expect(within(combo).getAllByText(/^(pr|pw|ev)$/)).toHaveLength(3);
        fireEvent.click(within(char("TargetHeatingCoolingState")).getByLabelText(/^More information: Permissions/));
        const dialog = screen.getByRole("dialog");
        for (const code of ["pr", "pw", "ev", "aa", "tw", "hd", "wr"]) {
            expect(
                within(dialog)
                    .getAllByText(code)
                    .some(e => e.tagName === "DT"),
            ).toBe(true);
        }
        expect(dialog.textContent).toContain("Read: HomeKit may read the value");
    });

    it("removes the override when nothing is checked", () => {
        const native = clone(fixture("b-typical-bridge.v1.expected"));
        native.bridge!.devices[1].services[0].characteristics.find(
            (x: any) => x.name === "TargetHeatingCoolingState",
        )!.properties = { perms: ["pr"] };
        const handle = open("Heizung Bad", native);
        fireEvent.click(perm("pr"));
        expect(heating(handle, "TargetHeatingCoolingState").properties).toEqual({});
    });

    it("a stored value that is not a string array is left to the generic field and not rewritten", () => {
        const native = clone(fixture("b-typical-bridge.v1.expected"));
        native.bridge!.devices[1].services[0].characteristics.find(
            (x: any) => x.name === "TargetHeatingCoolingState",
        )!.properties = { perms: [1, "pr"] };
        const handle = open("Heizung Bad", native);
        expect(screen.queryByTestId("yahka-perm-TargetHeatingCoolingState-pr")).toBeNull();
        expect(
            within(char("TargetHeatingCoolingState")).getByLabelText("Permissions", { selector: "input" }),
        ).toBeTruthy();
        expect(handle.onChange).not.toHaveBeenCalled();
    });
});

describe("valid values editor", () => {
    const chip = (v: number | string): HTMLElement => screen.getByTestId(`yahka-valid-TargetHeatingCoolingState-${v}`);

    it("adds and removes numbers and stores an array", () => {
        const handle = open("Heizung Bad");
        expect(chip(3)).toBeTruthy();
        fireEvent.click(within(chip(1)).getByTestId("CancelIcon"));
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual([0, 2, 3]);
        const input = screen.getByTestId("yahka-valid-input-TargetHeatingCoolingState");
        fireEvent.change(input, { target: { value: "7" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual([0, 2, 3, 7]);
        // a duplicate is ignored
        fireEvent.change(input, { target: { value: "7" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual([0, 2, 3, 7]);
        // text is rejected
        fireEvent.change(input, { target: { value: "abc" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(screen.getByText("Enter a number")).toBeTruthy();
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual([0, 2, 3, 7]);
    });

    it("preserves entries that are not numbers", () => {
        const native = clone(fixture("b-typical-bridge.v1.expected"));
        native.bridge!.devices[1].services[0].characteristics.find(
            (x: any) => x.name === "TargetHeatingCoolingState",
        )!.properties = { validValues: [0, "auto", 2] };
        const handle = open("Heizung Bad", native);
        expect(chip("auto")).toBeTruthy();
        fireEvent.click(within(chip(0)).getByTestId("CancelIcon"));
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual(["auto", 2]);
    });

    it("removing the last value drops the override", () => {
        const native = clone(fixture("b-typical-bridge.v1.expected"));
        native.bridge!.devices[1].services[0].characteristics.find(
            (x: any) => x.name === "TargetHeatingCoolingState",
        )!.properties = { validValues: [1] };
        const handle = open("Heizung Bad", native);
        fireEvent.click(within(chip(1)).getByTestId("CancelIcon"));
        expect(heating(handle, "TargetHeatingCoolingState").properties).toEqual({});
    });
});

describe("format and number editors", () => {
    it("the format select writes the id string and keeps an unknown stored format", () => {
        const native = clone(fixture("b-typical-bridge.v1.expected"));
        native.bridge!.devices[1].services[0].characteristics.find(
            (x: any) => x.name === "TargetHeatingCoolingState",
        )!.properties = { format: "weird" };
        const handle = open("Heizung Bad", native);
        const select = comboByLabel(char("TargetHeatingCoolingState"), "Format");
        expect(select.textContent).toContain("weird");
        choose(select, /^int/);
        expect(heating(handle, "TargetHeatingCoolingState").properties.format).toBe("int");
    });

    it("min/max/step keep writing numbers and show the unit", () => {
        const handle = open("Heizung Bad");
        const field = within(char("TargetTemperature")).getByLabelText<HTMLInputElement>("Maximal value", {
            selector: "input",
        });
        fireEvent.change(field, { target: { value: "28.5" } });
        expect(heating(handle, "TargetTemperature").properties.maxValue).toBe(28.5);
        expect(within(char("TargetTemperature")).getAllByText("celsius").length).toBeGreaterThan(0);
    });

    it("every property has a tooltip button", () => {
        open("Heizung Bad");
        const infoButtons = within(char("TargetHeatingCoolingState")).getAllByLabelText(/^More information/);
        // format, perms, min, max, step, validValues + characteristic info
        expect(infoButtons.length).toBeGreaterThanOrEqual(7);
    });
});

describe("valid value names", () => {
    it('shows "1 – Heat" for a named value and keeps the stored array numeric', () => {
        const handle = open("Heizung Bad");
        const chip = screen.getByTestId("yahka-valid-TargetHeatingCoolingState-1");
        expect(chip.textContent).toBe("1 – Heat");
        // a value without a name is shown plain
        fireEvent.click(within(chip).getByTestId("CancelIcon"));
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual([0, 2, 3]);
        const input = screen.getByTestId("yahka-valid-input-TargetHeatingCoolingState");
        fireEvent.change(input, { target: { value: "9" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(screen.getByTestId("yahka-valid-TargetHeatingCoolingState-9").textContent).toBe("9");
        expect(heating(handle, "TargetHeatingCoolingState").properties.validValues).toEqual([0, 2, 3, 9]);
    });

    it("names appear in the info dialog and humanize snake case", async () => {
        const { humanizeValueName } = await import("../ui/help/HapInfo");
        expect(humanizeValueName("HEAT_COOL")).toBe("Heat cool");
        open("Heizung Bad");
        fireEvent.click(screen.getByTestId("yahka-info-char-TargetHeatingCoolingState"));
        expect(screen.getByRole("dialog").textContent).toContain("0 – Off, 1 – Heat, 2 – Cool, 3 – Auto");
    });

    it("rejects Infinity and 1e400 without committing", () => {
        const handle = open("Heizung Bad");
        const input = screen.getByTestId("yahka-valid-input-TargetHeatingCoolingState");
        for (const text of ["Infinity", "1e400", "-Infinity"]) {
            fireEvent.change(input, { target: { value: text } });
            fireEvent.keyDown(input, { key: "Enter" });
            expect(screen.getByText("Enter a number")).toBeTruthy();
        }
        expect(handle.onChange).not.toHaveBeenCalled();
    });
});

describe("empty format option", () => {
    it("on a characteristic without stored properties writes nothing", () => {
        const handle = open("Heizung Bad");
        expect(
            within(char("TargetHeatingCoolingState")).getAllByText(
                "Defaults are shown. Any change stores your own list.",
            ).length,
        ).toBeGreaterThan(0);
        choose(comboByLabel(char("TargetHeatingCoolingState"), "Format"), "");
        expect(handle.onChange).not.toHaveBeenCalled();
    });

    it("setCharacteristicProperty keeps the reference when there is nothing to remove", async () => {
        const { setCharacteristicProperty } = await import("./hap");
        const config = { name: "X", enabled: true };
        expect(setCharacteristicProperty(config, "format", undefined)).toBe(config);
        const withProps = { name: "X", properties: { minValue: 1 } };
        expect(setCharacteristicProperty(withProps, "format", undefined)).toBe(withProps);
        expect(setCharacteristicProperty(withProps, "minValue", undefined)).toEqual({ name: "X", properties: {} });
    });
});

describe("community chips", () => {
    it("shows the chip in the custom select and the id in the delete label", () => {
        const handle = open("Wohnzimmer Licht");
        const panel = screen.getAllByTestId("yahka-service")[0];
        fireEvent.mouseDown(within(panel).getByLabelText("Custom Characteristic"));
        const option = within(screen.getByRole("listbox")).getByRole("option", { name: /Consumption/ });
        expect(option.textContent).toContain("community");
        fireEvent.click(option);
        fireEvent.click(within(panel).getByText("Add"));
        expect(within(char("Community: Watts")).getAllByText("community").length).toBeGreaterThan(0);
        expect(screen.getByLabelText("Delete Consumption (Community: Watts)")).toBeTruthy();
        void handle;
    });
});

describe("legacy properties values", () => {
    it("setCharacteristicProperty tolerates null and string properties like before", async () => {
        const { setCharacteristicProperty } = await import("./hap");
        for (const properties of [null, "x"]) {
            const config = { name: "X", properties };
            expect(() => setCharacteristicProperty(config, "format", undefined)).not.toThrow();
            expect(setCharacteristicProperty(config, "format", undefined)).toBe(config);
            expect(() => setCharacteristicProperty(config, "format", "int")).not.toThrow();
        }
    });
});
