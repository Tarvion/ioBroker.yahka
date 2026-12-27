// The content of a service panel or characteristic row is drawn when it is first opened, and stays from then on.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type * as ServiceTypeSelectModule from "./ServiceTypeSelect";
import type * as FunctionMenuModule from "../functions/FunctionMenu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusField } from "../show";
import { makeAdmin } from "../../../test/adminHost";
import { selectEntry } from "../../../test/harness";
import { clone, fixture } from "../../../test/helpers";

const renders = vi.hoisted(() => ({ serviceContent: 0, characteristicContent: 0 }));
vi.mock("./ServiceTypeSelect", async importOriginal => {
    const original = await importOriginal<typeof ServiceTypeSelectModule>();
    return {
        ...original,
        ServiceTypeSelect: (props: Parameters<typeof original.ServiceTypeSelect>[0]) => {
            renders.serviceContent += 1;
            return <original.ServiceTypeSelect {...props} />;
        },
    };
});
vi.mock("../functions/FunctionMenu", async importOriginal => {
    const original = await importOriginal<typeof FunctionMenuModule>();
    return {
        ...original,
        FunctionMenu: (props: Parameters<typeof original.FunctionMenu>[0]) => {
            // (the availability state of the device has a function menu of its own)
            if (/^yahka-(inOut|conversion)Function-/.test(props.testId ?? "")) {
                renders.characteristicContent += 1;
            }
            return <original.FunctionMenu {...props} />;
        },
    };
});

beforeEach(() => {
    renders.serviceContent = 0;
    renders.characteristicContent = 0;
});
afterEach(cleanup);

const typical = (): Record<string, any> => fixture("b-typical-bridge.v1.expected") as Record<string, any>;

function open(native = typical()) {
    const made = makeAdmin("DeviceTree", "bridge.devices", native);
    render(<made.Admin />);
    return made.admin;
}

const service = (i = 0): HTMLElement => screen.getAllByTestId("yahka-service")[i];
const char = (name: string): HTMLElement => screen.getByTestId(`yahka-char-${name}`);

/** the header of a panel or row: its first button is the one that expands it */
const header = (card: HTMLElement): HTMLElement => card.querySelector<HTMLElement>("[aria-expanded]")!;
const toggle = (card: HTMLElement): void => {
    fireEvent.click(header(card));
};

describe("closed cards have no content", () => {
    it("a closed service is not drawn, and a keystroke does not draw it", () => {
        open();
        selectEntry("Wohnzimmer Licht");
        expect(header(service()).getAttribute("aria-expanded")).toBe("false");
        fireEvent.change(screen.getByTestId("yahka-name"), { target: { value: "Lampe" } });
        expect(renders).toEqual({ serviceContent: 0, characteristicContent: 0 });
        expect(screen.queryByTestId("yahka-char-On")).toBeNull();
    });

    it("an open service does not draw its closed characteristic rows", () => {
        open();
        selectEntry("Wohnzimmer Licht");
        toggle(service());
        expect(char("On")).toBeTruthy();
        expect(renders.characteristicContent).toBe(0);
        toggle(char("On"));
        // in-out and conversion of the one open row
        expect(renders.characteristicContent).toBe(2);
    });

    it("every aria-controls points to an element, closed and open", () => {
        open();
        selectEntry("Wohnzimmer Licht");
        const check = (): void => {
            for (const element of screen.getByTestId("yahka-editor").querySelectorAll("[aria-controls]")) {
                expect(document.getElementById(element.getAttribute("aria-controls")!)).not.toBeNull();
            }
        };
        check();
        toggle(service());
        check();
        toggle(char("On"));
        check();
        toggle(service());
        check();
        expect(header(service()).getAttribute("aria-expanded")).toBe("false");
    });

    it("closed services are validated and saved as they are", () => {
        const native = typical();
        native.bridge.devices[0].services[0].characteristics[1].inOutParameters = "";
        const admin = open(native);
        selectEntry("Wohnzimmer Licht");
        expect(screen.getByTestId("yahka-validation").textContent).toContain("On");
        fireEvent.change(screen.getByTestId("yahka-name"), { target: { value: "Lampe" } });
        expect(admin.current().bridge.devices[0].services).toEqual(native.bridge.devices[0].services);
    });
});

describe("what was typed into a card survives closing it", () => {
    const withExtras = (): Record<string, any> => {
        const native = typical();
        const characteristics = native.bridge.devices[0].services[0].characteristics;
        characteristics[2].conversionFunction = "script";
        characteristics[2].conversionParameters = { toHomeKit: "return value;" };
        characteristics[3].inOutFunction = "ioBroker.State";
        characteristics[3].conversionFunction = "map";
        delete characteristics[3].conversionParameters;
        return native;
    };
    const closeAndReopen = (name: string): void => {
        toggle(char(name));
        toggle(service());
        toggle(service());
        toggle(char(name));
    };

    it("a half typed valid value, script whitespace and a map row with invalid JSON", () => {
        const admin = open(withExtras());
        selectEntry("Wohnzimmer Licht");
        toggle(service());

        toggle(char("Brightness"));
        const script = (): HTMLTextAreaElement =>
            within(char("Brightness")).getByRole<HTMLTextAreaElement>("textbox", { name: "ioBroker → HomeKit" });
        fireEvent.change(script(), { target: { value: "return value;\n" } });
        closeAndReopen("Brightness");
        expect(script().value).toBe("return value;\n");

        toggle(char("Hue"));
        fireEvent.click(within(char("Hue")).getByRole("button", { name: "Add new mapping" }));
        const simple = (): HTMLElement => within(char("Hue")).getByRole("checkbox", { name: "is simple value" });
        fireEvent.click(simple());
        const left = (): HTMLInputElement => within(char("Hue")).getByLabelText<HTMLInputElement>("ioBroker Value");
        fireEvent.change(left(), { target: { value: '{"a":' } });
        const written = admin.onChange.mock.calls.length;
        closeAndReopen("Hue");
        expect(left().value).toBe('{"a":');
        expect(admin.onChange.mock.calls.length).toBe(written);
    });

    it("a half typed number and the picked custom characteristic", () => {
        const admin = open();
        selectEntry("Heizung Bad");
        toggle(service());
        toggle(char("TargetTemperature"));
        const minimum = (): HTMLInputElement =>
            within(char("TargetTemperature")).getAllByLabelText<HTMLInputElement>("Minimal value")[0];
        fireEvent.focus(minimum());
        fireEvent.change(minimum(), { target: { value: "1." } });
        closeAndReopen("TargetTemperature");
        expect(minimum().value).toBe("1.");
        const written = admin.onChange.mock.calls.length;
        const custom = (): HTMLInputElement =>
            within(service()).getByLabelText<HTMLInputElement>("Custom Characteristic");
        fireEvent.mouseDown(custom());
        fireEvent.click(within(screen.getByRole("listbox")).getAllByRole("option")[0]);
        const picked = custom().value;
        toggle(service());
        toggle(service());
        expect(custom().value).toBe(picked);
        expect(admin.onChange.mock.calls.length).toBe(written);
    });
});

const showButtonOf = (code: string): HTMLElement =>
    within(
        within(screen.getByTestId("yahka-validation"))
            .getAllByRole("alert")
            .find(alert => alert.getAttribute("data-code") === code)!,
    ).getByTestId("yahka-validation-show");
const activeField = (): string | null | undefined =>
    document.activeElement?.closest("[data-yahka-field]")?.getAttribute("data-yahka-field");

describe("Show opens closed cards and focuses the field", () => {
    /** adds a device with the problem; it is not the selected one */
    const broken = (edit: (service: any) => void): Record<string, any> => {
        const native = typical();
        const light = clone(native.bridge.devices[0]);
        light.name = "Kaputt";
        delete light.hapUuidSeed;
        edit(light.services[0]);
        native.bridge.devices.push(light);
        return native;
    };

    it.each([
        [
            "a conversion parameter of another device",
            "scale-bounds-invalid",
            "service.0.char.Brightness.conversionParameters",
            (s: any) => {
                s.characteristics[2].conversionParameters = { "homekit.min": 1, "homekit.max": 1 };
            },
        ],
        [
            "an in-out parameter of another device",
            "characteristic-state-missing",
            "service.0.char.On.inOutParameters",
            (s: any) => {
                s.characteristics[1].inOutParameters = "";
            },
        ],
        ["a subtype of another device", "service-subtype-missing", "service.0.subType", (s: any) => s],
    ])("%s, again after the cards were closed", async (label, code, field, edit) => {
        const native = broken(edit);
        if (label.startsWith("a subtype")) {
            const last = native.bridge.devices[native.bridge.devices.length - 1];
            last.services[0].subType = "x";
            last.services.push(clone(last.services[0]));
        }
        open(native);
        selectEntry("Garagentor");
        fireEvent.click(showButtonOf(code));
        await waitFor(() => expect(activeField()).toBe(field));
        expect(screen.getByTestId("yahka-breadcrumb").textContent).toContain("Kaputt");
        const index = 0;
        toggle(service(index));
        expect(header(service(index)).getAttribute("aria-expanded")).toBe("false");
        (document.activeElement as HTMLElement).blur();
        fireEvent.click(showButtonOf(code));
        await waitFor(() => expect(activeField()).toBe(field));
        expect(header(service(index)).getAttribute("aria-expanded")).toBe("true");
    });

    it("a characteristic of a camera service", async () => {
        const native = fixture("c-camera.v1.expected") as Record<string, any>;
        native.cameras[0].services[0].characteristics[0].inOutParameters = "";
        const made = makeAdmin("CameraList", "cameras", native);
        render(<made.Admin />);
        fireEvent.click(showButtonOf("characteristic-state-missing"));
        await waitFor(() => expect(activeField()).toBe("service.0.char.MotionDetected.inOutParameters"));
        expect(made.admin.onChange).not.toHaveBeenCalled();
    });
});

describe("Show waits for a card that is still opening", () => {
    it("scrolls and focuses only once the card around the field has its full height", () => {
        vi.useFakeTimers();
        try {
            const root = document.body.appendChild(document.createElement("div"));
            root.innerHTML = '<div class="MuiCollapse-root"><input data-yahka-field="name"></div>';
            const input = root.querySelector("input")!;
            const scroll = vi.fn();
            input.scrollIntoView = scroll;
            const done = vi.fn();
            focusField(root, { list: "devices", index: 0, field: "name" }, done);
            vi.advanceTimersByTime(200);
            expect([scroll.mock.calls.length, done.mock.calls.length]).toEqual([0, 0]);
            root.firstElementChild!.classList.add("MuiCollapse-entered");
            vi.advanceTimersByTime(50);
            expect([scroll.mock.calls.length, done.mock.calls.length]).toEqual([1, 1]);
            expect(document.activeElement).toBe(input);
            root.remove();
        } finally {
            vi.useRealTimers();
        }
    });
});
