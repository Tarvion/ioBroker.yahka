// Service cards and characteristic rows are redrawn only when what they show changes. A card that was not redrawn
// must still write into the services as they are NOW.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18n } from "@iobroker/gui-components";
import type * as ServiceTypeSelectModule from "./ServiceTypeSelect";
import type * as FunctionMenuModule from "../functions/FunctionMenu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServicesEditor } from "./ServicesEditor";
import { makeAdmin } from "../../../test/adminHost";
import { chooseFunction, comboByLabel, functionMenuByLabel, selectEntry } from "../../../test/harness";
import { clone, fixture } from "../../../test/helpers";

/** which service panels (by service type) and characteristic rows (by name) were drawn */
const drawn = vi.hoisted(() => ({ panels: [] as string[], rows: [] as string[] }));
vi.mock("./ServiceTypeSelect", async importOriginal => {
    const original = await importOriginal<typeof ServiceTypeSelectModule>();
    return {
        ...original,
        ServiceTypeSelect: (props: Parameters<typeof original.ServiceTypeSelect>[0]) => {
            drawn.panels.push(props.value);
            return <original.ServiceTypeSelect {...props} />;
        },
    };
});
vi.mock("../functions/FunctionMenu", async importOriginal => {
    const original = await importOriginal<typeof FunctionMenuModule>();
    return {
        ...original,
        FunctionMenu: (props: Parameters<typeof original.FunctionMenu>[0]) => {
            const match = /^yahka-inOutFunction-(.+)$/.exec(props.testId ?? "");
            if (match) {
                drawn.rows.push(match[1]);
            }
            return <original.FunctionMenu {...props} />;
        },
    };
});

const reset = (): void => {
    drawn.panels.length = 0;
    drawn.rows.length = 0;
};
beforeEach(reset);
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const state = (id: string): Record<string, any> => ({
    inOutFunction: "ioBroker.State",
    inOutParameters: id,
    conversionFunction: "passthrough",
});

/** the first device gets a light and a switch */
const native = (): Record<string, any> => {
    const config = fixture("b-typical-bridge.v1.expected") as Record<string, any>;
    config.bridge.devices[0].services = [
        {
            name: "Alpha",
            type: "Lightbulb",
            subType: "",
            characteristics: [
                { name: "On", enabled: true, ...state("a.on") },
                { name: "Brightness", enabled: true, ...state("a.bri") },
            ],
        },
        {
            name: "Beta",
            type: "Switch",
            subType: "",
            characteristics: [{ name: "On", enabled: true, ...state("b.on") }],
        },
    ];
    return config;
};

const panel = (i: number): HTMLElement => screen.getAllByTestId("yahka-service")[i];
const row = (i: number, name: string): HTMLElement => within(panel(i)).getByTestId(`yahka-char-${name}`);
const expand = (card: HTMLElement): void => {
    fireEvent.click(card.querySelector<HTMLElement>("[aria-expanded]")!);
};
const serviceName = (i: number): HTMLInputElement =>
    within(panel(i)).getByRole<HTMLInputElement>("textbox", { name: "Service Name" });
const stateOf = (i: number, name: string): HTMLInputElement =>
    within(row(i, name)).getAllByLabelText<HTMLInputElement>("State", { selector: "input" })[0];
const type = (field: HTMLInputElement, value: string): void => {
    fireEvent.change(field, { target: { value } });
};
const enabledBox = (card: HTMLElement): HTMLElement => within(card).getAllByRole("checkbox", { name: "Enabled" })[0];

/** opens both services and the rows with a state */
function openCards(): void {
    expand(panel(0));
    expand(panel(1));
    expand(row(0, "On"));
    expand(row(0, "Brightness"));
    expand(row(1, "On"));
    reset();
}

describe("cards redraw only for their own content", () => {
    const open = (config = native()) => {
        const made = makeAdmin("DeviceTree", "bridge.devices", config);
        render(<made.Admin />);
        selectEntry("Wohnzimmer Licht");
        openCards();
        return made.admin;
    };
    const services = (admin: { current: () => Record<string, any> }): any[] =>
        admin.current().bridge.devices[0].services;

    it("typing the device name redraws no card", () => {
        open();
        type(screen.getByTestId<HTMLInputElement>("yahka-name"), "Lampe");
        expect(drawn).toEqual({ panels: [], rows: [] });
    });

    it("typing in one characteristic redraws that row and the card around it", () => {
        const admin = open();
        type(stateOf(0, "On"), "neu.on");
        expect(drawn).toEqual({ panels: ["Lightbulb"], rows: ["On"] });
        expect(services(admin)[0].characteristics[0].inOutParameters).toBe("neu.on");
        expect(stateOf(0, "On").value).toBe("neu.on");
    });

    it("two writes of different cards in the same tick", () => {
        const admin = open();
        const first = enabledBox(row(0, "On"));
        const second = enabledBox(row(0, "Brightness"));
        const other = enabledBox(row(1, "On"));
        act(() => {
            fireEvent.click(first);
            fireEvent.click(second);
            fireEvent.click(other);
        });
        expect(services(admin).flatMap(s => s.characteristics.map((c: any) => c.enabled))).toEqual([
            false,
            false,
            false,
        ]);
    });

    it("after deleting a characteristic, a row that was not redrawn writes into what is left", () => {
        const admin = open();
        fireEvent.click(within(row(0, "Brightness")).getByRole("button", { name: /^Delete / }));
        reset();
        fireEvent.click(enabledBox(row(1, "On")));
        type(stateOf(0, "On"), "neu");
        expect(services(admin)[0].characteristics).toEqual([{ name: "On", enabled: true, ...state("neu") }]);
        expect(services(admin)[1].characteristics[0].enabled).toBe(false);
    });

    it("after deleting a service, the other one writes to its own place", () => {
        const admin = open();
        fireEvent.click(within(panel(0)).getByRole("button", { name: "Delete service" }));
        type(serviceName(0), "Beta 2");
        type(stateOf(0, "On"), "b.neu");
        expect(services(admin).map(s => [s.name, s.characteristics[0].inOutParameters])).toEqual([["Beta 2", "b.neu"]]);
    });

    it("after adding a service, and after an outside change that undoes everything", () => {
        const admin = open();
        fireEvent.click(screen.getByRole("button", { name: "Add Service" }));
        type(serviceName(0), "Alpha 2");
        expect(services(admin).map(s => s.name)).toEqual(["Alpha 2", "Beta", ""]);
        admin.set({ data: native() });
        selectEntry("Wohnzimmer Licht");
        expand(panel(0));
        expand(row(0, "On"));
        type(stateOf(0, "On"), "frisch");
        expect(services(admin).map(s => s.name)).toEqual(["Alpha", "Beta"]);
        expect(services(admin)[0].characteristics[0].inOutParameters).toBe("frisch");
    });

    it("after copying the device, the copy is edited and the original is left alone", () => {
        const admin = open();
        fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
        expand(panel(0));
        type(serviceName(0), "Kopie");
        const devices = admin.current().bridge.devices;
        expect(devices[0].services[0].name).toBe("Alpha");
        expect(devices[devices.length - 1].services[0].name).toBe("Kopie");
    });

    it("a sibling changes: link targets and the subtype warning follow", () => {
        open();
        type(serviceName(1), "Gamma");
        fireEvent.mouseDown(comboByLabel(panel(0), "Link to"));
        expect(screen.getByRole("listbox").textContent).toContain("Gamma");
        fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
        const subType = (): HTMLInputElement => within(panel(1)).getByTestId<HTMLInputElement>("yahka-service-subtype");
        expect(subType().required).toBe(false);
        chooseFunction(functionMenuByLabel(panel(1), "Service Type"), /^Lightbulb/);
        expect(subType().required).toBe(true);
        expect(subType().getAttribute("aria-invalid")).toBe("true");
        fireEvent.click(within(screen.getByTestId("yahka-editor")).getAllByRole("checkbox", { name: "Enabled" })[0]);
        expect(subType().required).toBe(false);
    });

    it("another language", async () => {
        const admin = open();
        vi.spyOn(I18n, "getLanguage").mockReturnValue("de");
        admin.set({});
        // everything is mounted again for the new language
        selectEntry("Wohnzimmer Licht");
        await waitFor(() => expect(panel(0).textContent).toContain("Leuchte"));
    });
});

describe("writes without a render in between", () => {
    const mount = () => {
        const onChange = vi.fn();
        render(
            <ServicesEditor
                services={clone(native().bridge.devices[0].services)}
                ownerEnabled
                onChange={onChange}
            />,
        );
        openCards();
        return () => onChange.mock.lastCall![0] as any[];
    };

    it("service A, then B, then A again", () => {
        const last = mount();
        type(serviceName(0), "A neu");
        type(serviceName(1), "B neu");
        fireEvent.click(within(panel(0)).getByRole("checkbox", { name: "Primary Service" }));
        expect(last().map(s => [s.name, s.isPrimary])).toEqual([
            ["A neu", true],
            ["B neu", undefined],
        ]);
    });

    it("characteristic 1, then 2", () => {
        const last = mount();
        type(stateOf(0, "On"), "eins");
        type(stateOf(0, "Brightness"), "zwei");
        expect(last()[0].characteristics.map((c: any) => c.inOutParameters)).toEqual(["eins", "zwei"]);
    });

    it("a deleted characteristic stays deleted when another one is edited", () => {
        const last = mount();
        fireEvent.click(within(row(0, "On")).getByRole("button", { name: /^Delete / }));
        fireEvent.click(enabledBox(row(0, "Brightness")));
        expect(last()[0].characteristics.map((c: any) => [c.name, c.enabled])).toEqual([["Brightness", false]]);
    });
});

describe("a card that moved up", () => {
    it('opens for "Show" after the service before it was deleted', async () => {
        const config = native();
        const list = config.bridge.devices[0].services;
        // no names: deleting the first service changes nothing on the second card but its position
        list.forEach((service: any) => (service.name = ""));
        list[1].characteristics[0].inOutParameters = "";
        const made = makeAdmin("DeviceTree", "bridge.devices", config);
        render(<made.Admin />);
        selectEntry("Wohnzimmer Licht");
        fireEvent.click(within(panel(0)).getByRole("button", { name: "Delete service" }));
        const header = (): string | null => panel(0).querySelector("[aria-expanded]")!.getAttribute("aria-expanded");
        expect(header()).toBe("false");
        const alert = within(screen.getByTestId("yahka-validation"))
            .getAllByRole("alert")
            .find(entry => entry.getAttribute("data-code") === "characteristic-state-missing")!;
        fireEvent.click(within(alert).getByTestId("yahka-validation-show"));
        await waitFor(() =>
            expect(document.activeElement?.closest("[data-yahka-field]")?.getAttribute("data-yahka-field")).toBe(
                "service.0.char.On.inOutParameters",
            ),
        );
        expect(header()).toBe("true");
    });
});
