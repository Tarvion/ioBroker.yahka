// The "HomeKit-ID" (`hapUuidSeed`) of a bridged device: shown, unlocked on purpose, and never silently doubled.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import DeviceTree from "../../components/DeviceTree";
import MigrationGate from "../../components/MigrationGate";
import { allIssues, blockingIssues } from "../../lib/validation";
import type { CustomItemProps } from "../../types";
import { makeHost, selectEntry } from "../../../test/harness";
import { rowAction } from "../../../test/nav-helpers";
import { clone, fixture } from "../../../test/helpers";

afterEach(cleanup);

const device = (name: string, extra: Record<string, unknown> = {}): any => ({
    configType: "customdevice",
    enabled: true,
    name,
    category: 8,
    services: [],
    ...extra,
});
const seeded = (name: string, seed: string, extra: Record<string, unknown> = {}): any =>
    device(name, { hapUuidSeed: seed, ...extra });
const own = (name: string, extra: Record<string, unknown> = {}): any =>
    device(name, {
        publishAsOwnDevice: true,
        username: "AA:BB:CC:DD:EE:0F",
        pincode: "123-45-678",
        ...extra,
    });

function nativeOf(devices: any[]): any {
    const data: any = fixture("b-typical-bridge.v1.expected");
    data.bridge.devices = devices;
    data.cameras = [];
    return data;
}

/** The tree and the gate on one data, as on the Devices tab. `loaded: null` = admin passes no `originalData`. */
function Tab(props: CustomItemProps): React.JSX.Element {
    return (
        <>
            <MigrationGate
                {...props}
                attr="_gate"
            />
            <DeviceTree {...props} />
        </>
    );
}

function open(devices: any[], loaded?: any[] | null, extra: Partial<CustomItemProps> = {}) {
    const data = nativeOf(devices);
    const originalData = loaded === null ? undefined : nativeOf(clone(loaded ?? devices));
    const host = makeHost(Tab, "bridge.devices", data, {
        extra: { ...extra, originalData },
    });
    const view = render(<host.Host />);
    return { ...host, ...view };
}

const devicesOf = (handle: { current: () => any }): any[] => handle.current().bridge.devices;
const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>("textbox", { name: "HomeKit-ID" });
const pencil = (): HTMLElement | null => screen.queryByRole("button", { name: "Unlock HomeKit-ID" });
const unlock = (): void => {
    fireEvent.click(pencil()!);
    fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByRole("button", { name: "Unlock" }));
};
const type = (value: string): void => {
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value } });
};
const leave = (): void => {
    fireEvent.blur(field());
};
const enter = (value: string): void => {
    type(value);
    leave();
};
const panel = (): string => screen.queryByTestId("yahka-validation")?.textContent ?? "";
const fieldError = (): HTMLElement | null => screen.queryByTestId("yahka-hapid-error");
const lastError = (handle: { onError: { mock: { calls: any[][] } } }, attr: string): unknown =>
    handle.onError.mock.calls.filter(call => call[0] === attr).at(-1)?.[1];

/** Save is possible only when neither the tree nor the gate (which stays on every tab) reports an error. */
const blocked = (handle: any): boolean => {
    const tree = lastError(handle, "bridge.devices");
    const gate = lastError(handle, "_gate");
    expect(Boolean(tree)).toBe(Boolean(gate));
    return Boolean(tree);
};

describe("HomeKit-ID field", () => {
    it("shows the stored seed verbatim, locked but selectable; viewing and unlocking write nothing", () => {
        const { handle } = open([seeded("Lamp", "Yahka-0:Old name_1")]);
        selectEntry("Lamp");
        expect(field().value).toBe("Yahka-0:Old name_1");
        expect(field().readOnly).toBe(true);
        expect(field().disabled).toBe(false);
        unlock();
        expect(field().readOnly).toBe(false);
        expect(pencil()).toBeNull();
        fireEvent.focus(field());
        leave();
        expect(handle.onChange).not.toHaveBeenCalled();
    });

    it("unlocking asks first, with the one-save rule; cancel keeps it locked and returns the focus", async () => {
        open([seeded("Lamp", "abc")]);
        selectEntry("Lamp");
        const button = pencil()!;
        button.focus();
        fireEvent.click(button);
        const dialog = screen.getByTestId("yahka-confirm");
        expect(dialog.textContent).toContain("room, scenes and automations");
        expect(dialog.textContent).toContain("save once");
        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
        await waitFor(() => expect(screen.queryByTestId("yahka-confirm")).toBeNull());
        expect(field().readOnly).toBe(true);
        await waitFor(() => expect(document.activeElement).toBe(pencil()));
    });

    it("after confirming, the focus is in the field; its description has the one-save rule", async () => {
        open([seeded("Lamp", "abc")]);
        selectEntry("Lamp");
        pencil()!.focus();
        unlock();
        await waitFor(() => expect(document.activeElement).toBe(field()));
        const ids = field().getAttribute("aria-describedby") ?? "";
        const description = ids
            .split(" ")
            .map(id => document.getElementById(id)?.textContent ?? "")
            .join(" ");
        expect(description).toContain("save once");
    });

    it("the help text of the field has the one-save rule", () => {
        open([seeded("Lamp", "abc")]);
        selectEntry("Lamp");
        fireEvent.click(screen.getByTestId("yahka-tip-hapId"));
        expect(screen.getByRole("dialog").textContent).toContain("save once");
    });

    it("locks again for another device, and stays with its device when indices move", () => {
        open([seeded("Ant", "a"), seeded("Bee", "b"), seeded("Cat", "c")]);
        selectEntry("Bee");
        unlock();
        selectEntry("Cat");
        expect(field().readOnly).toBe(true);
        selectEntry("Bee");
        expect(field().readOnly).toBe(true);
        unlock();
        rowAction("Ant", "Remove");
        fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByRole("button", { name: "Remove" }));
        expect(field().value).toBe("b");
        rowAction("Bee", "Remove");
        fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByRole("button", { name: "Remove" }));
        selectEntry("Cat");
        expect(field().readOnly).toBe(true);
    });

    it("a read-only config: locked, no unlock, and locked again when it is editable again", () => {
        const data = nativeOf([seeded("Lamp", "abc")]);
        const tree = (configVersion: number): React.JSX.Element => (
            <DeviceTree
                data={{ ...data, configVersion }}
                attr="bridge.devices"
                onChange={() => undefined}
            />
        );
        const view = render(tree(1));
        selectEntry("Lamp");
        unlock();
        view.rerender(tree(99));
        // the read-only editor is `inert`: nothing in it has an accessible role any more
        const input = screen.getByTestId<HTMLInputElement>("yahka-hapid");
        expect(input.readOnly).toBe(true);
        expect(screen.getByLabelText("Unlock HomeKit-ID", { selector: "button" }).hasAttribute("disabled")).toBe(true);
        view.rerender(tree(1));
        expect(field().readOnly).toBe(true);
    });

    it("writes trimmed; an empty field writes nothing and restores on leaving", () => {
        const { handle } = open([seeded("Lamp", "abc")]);
        selectEntry("Lamp");
        unlock();
        type("  new id  ");
        expect(devicesOf(handle)[0].hapUuidSeed).toBe("new id");
        leave();
        expect(field().value).toBe("new id");

        handle.onChange.mockClear();
        type(" new id ");
        leave();
        expect(handle.onChange).not.toHaveBeenCalled();

        type("");
        expect(handle.onChange).not.toHaveBeenCalled();
        expect(field().value).toBe("");
        leave();
        expect(field().value).toBe("new id");
        expect(handle.onChange).not.toHaveBeenCalled();

        type("n");
        fireEvent.change(field(), { target: { value: "   " } });
        leave();
        expect(devicesOf(handle)[0].hapUuidSeed).toBe("new id");
        expect(field().value).toBe("new id");
    });

    it("a device without an ID says so, stays without one, and can take one over", () => {
        const { handle } = open([device("Lamp")]);
        selectEntry("Lamp");
        expect(field().value).toBe("");
        expect(field().placeholder).toBe("Comes from the name");
        unlock();
        fireEvent.focus(field());
        leave();
        expect(handle.onChange).not.toHaveBeenCalled();
        type("x");
        fireEvent.change(field(), { target: { value: "" } });
        leave();
        expect("hapUuidSeed" in devicesOf(handle)[0]).toBe(false);
        enter("taken over");
        expect(devicesOf(handle)[0].hapUuidSeed).toBe("taken over");
    });

    it("a device published on its own has a note instead, and keeps its stored seed", () => {
        const { handle } = open([own("Lamp", { hapUuidSeed: "kept" })]);
        selectEntry("Lamp");
        expect(screen.queryByRole("textbox", { name: "HomeKit-ID" })).toBeNull();
        expect(pencil()).toBeNull();
        expect(screen.getByTestId("yahka-hapid-own").textContent).toContain("username");
        expect(handle.onChange).not.toHaveBeenCalled();
        expect(devicesOf(handle)[0].hapUuidSeed).toBe("kept");
    });
});

describe("duplicate HomeKit-IDs", () => {
    const two = () => [seeded("Old", "id-old"), seeded("New", "id-new")];

    it("entered now: error at the field with Show, Save blocked; gone when the other one is deleted", () => {
        const { handle } = open(two());
        selectEntry("New");
        expect(blocked(handle)).toBe(false);
        unlock();
        enter("id-old");
        expect(fieldError()?.textContent).toContain('"Old"');
        expect(field().getAttribute("aria-invalid")).toBe("true");
        expect(field().getAttribute("aria-describedby")).toBeTruthy();
        expect(panel()).toContain("HomeKit-ID used twice");
        expect(blocked(handle)).toBe(true);

        fireEvent.click(within(fieldError()!).getByRole("button", { name: "Show" }));
        expect(screen.getByTestId("yahka-breadcrumb").textContent).toBe("Old");
        expect(fieldError()?.textContent).toContain('"New"');

        rowAction("Old", "Remove");
        fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByRole("button", { name: "Remove" }));
        expect(blocked(handle)).toBe(false);
        expect(panel()).not.toContain("HomeKit-ID used twice");
        selectEntry("New");
        expect(fieldError()).toBeNull();
    });

    it("delete first, then paste: never an error", () => {
        const { handle } = open(two());
        rowAction("Old", "Remove");
        fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByRole("button", { name: "Remove" }));
        selectEntry("New");
        unlock();
        enter("id-old");
        expect(fieldError()).toBeNull();
        expect(blocked(handle)).toBe(false);
    });

    it("clears when the other ID is changed", () => {
        const { handle } = open(two());
        selectEntry("New");
        unlock();
        enter("id-old");
        selectEntry("Old");
        unlock();
        enter("something else");
        expect(fieldError()).toBeNull();
        expect(blocked(handle)).toBe(false);
    });

    it.each([
        ["disabled", seeded("Holder", "held", { enabled: false })],
        ["published on its own", own("Holder", { hapUuidSeed: "held" })],
    ])("a %s holder counts too", (_label, holder) => {
        const { handle } = open([holder, seeded("New", "id-new")]);
        selectEntry("New");
        unlock();
        enter("held");
        expect(fieldError()).not.toBeNull();
        expect(blocked(handle)).toBe(true);
        fireEvent.click(within(fieldError()!).getByRole("button", { name: "Show" }));
        expect(screen.getByTestId("yahka-breadcrumb").textContent).toBe("Holder");
    });

    it("the ID that a device without one gets from its name is in use", () => {
        const devices = [device("Lamp"), seeded("New", "id-new")];
        const ident = nativeOf([]).bridge.ident;
        const { handle } = open(devices);
        selectEntry("New");
        unlock();
        enter(`${ident}:Lamp`);
        expect(fieldError()?.textContent).toContain("gets its HomeKit identity from its name");
        expect(blocked(handle)).toBe(true);
    });

    it("an own device without an ID does not use its name", () => {
        const ident = nativeOf([]).bridge.ident;
        const { handle } = open([own("Lamp"), seeded("New", "id-new")]);
        selectEntry("New");
        unlock();
        enter(`${ident}:Lamp`);
        expect(fieldError()).toBeNull();
        expect(blocked(handle)).toBe(false);
    });

    it("already in the loaded config: a warning only, also after a remount and other edits", () => {
        const services = [{ type: "Switch", name: "Power" }];
        const devices = [seeded("Ant", "same", { services }), seeded("Bee", "same")];
        for (let mount = 0; mount < 2; mount++) {
            const { handle, unmount } = open(devices);
            expect(panel()).toContain("HomeKit-ID used twice");
            expect(panel()).toContain('"Ant"');
            expect(panel()).toContain('"Bee"');
            expect(blocked(handle)).toBe(false);
            fireEvent.click(within(screen.getByTestId("yahka-validation")).getByTestId("yahka-validation-show"));
            expect(field().value).toBe("same");
            expect(fieldError()).toBeNull();
            // renaming one of them does not make the old duplicate a new one
            fireEvent.change(screen.getByTestId("yahka-name"), { target: { value: "Renamed" } });
            expect(blocked(handle)).toBe(false);
            unmount();
        }
    });

    it("a third device taking an already doubled ID is new; in place of one of the two it is a warning", () => {
        const devices = [seeded("Ant", "same"), seeded("Bee", "same"), seeded("Cat", "c", { services: [{}] })];
        const { handle } = open(devices);
        selectEntry("Cat");
        unlock();
        enter("same");
        expect(blocked(handle)).toBe(true);
        rowAction("Ant", "Remove");
        fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByRole("button", { name: "Remove" }));
        selectEntry("Cat");
        expect(blocked(handle)).toBe(false);
        expect(panel()).toContain("HomeKit-ID used twice");
    });

    it("the saved state is the new baseline; without one, nothing ever blocks", () => {
        const pair = [seeded("Ant", "same"), seeded("Bee", "same")];
        expect(blocked(open(pair, [pair[0], seeded("Bee", "b")]).handle)).toBe(true);
        cleanup();
        expect(blocked(open(pair, pair).handle)).toBe(false);
        cleanup();
        expect(blocked(open(pair, null).handle)).toBe(false);
        expect(panel()).toContain("HomeKit-ID used twice");
    });

    it("a loaded config from before the migration never blocks", () => {
        const devices = [device("Lamp", { enabled: false }), seeded("Lamp", `${nativeOf([]).bridge.ident}:Lamp`)];
        const before = nativeOf([device("Lamp", { enabled: false }), device("Lamp")]);
        delete before.configVersion;
        const host = makeHost(Tab, "bridge.devices", nativeOf(devices), {
            extra: { originalData: before },
        });
        render(<host.Host />);
        expect(blocked(host.handle)).toBe(false);
    });

    it("the identity warning for namesakes stays the only one for an old config", () => {
        const ident = nativeOf([]).bridge.ident;
        open([seeded("Lamp", `${ident}:Lamp`, { groupString: "EG" }), device("Lamp")]);
        expect(panel()).toContain("Identity depends on another device");
        expect(panel()).not.toContain("HomeKit-ID used twice");
    });

    it("a copy gets an ID of its own", () => {
        const { handle } = open([seeded("Lamp", "id-old")]);
        rowAction("Lamp", "Duplicate");
        const [source, copy] = devicesOf(handle);
        expect(copy.hapUuidSeed).toMatch(/^[^:]+:[0-9a-f]{8}$/);
        expect(copy.hapUuidSeed).not.toBe(source.hapUuidSeed);
        expect(blocked(handle)).toBe(false);
    });
});

const errorsOf = (native: any, loaded: any): string[] =>
    blockingIssues(allIssues(native, loaded))
        .filter(issue => issue.code === "duplicate-hap-id")
        .map(issue => issue.path);
const errors = (now: any[], before: any[]): string[] => errorsOf(nativeOf(now), nativeOf(before));

describe("duplicate HomeKit-IDs: only stored IDs block, names never do", () => {
    const ident: string = nativeOf([]).bridge.ident;
    const lamp = `${ident}:Lamp`;
    const svc = (name: string): any => ({ services: [{ type: "Switch", name }] });

    it.each<[string, any[], any[]]>([
        [
            "a seedless device renamed to a name whose ID another one has stored",
            [seeded("Holder", lamp), device("Other")],
            [seeded("Holder", lamp), device("Lamp")],
        ],
        [
            "the holder renamed and a seedless one taking its old name",
            [seeded("Lamp", lamp), device("Other")],
            [seeded("Renamed", lamp), device("Lamp")],
        ],
        [
            "a seedless own device switched to bridged",
            [seeded("Holder", lamp), own("Lamp")],
            [seeded("Holder", lamp), device("Lamp")],
        ],
        [
            "one of an old duplicate with a new name and other services",
            [seeded("Ant", "same"), seeded("Bee", "same", svc("a"))],
            [seeded("Ant", "same"), seeded("Cat", "same", svc("b"))],
        ],
        [
            "one of an old duplicate with a new name and no services",
            [seeded("Ant", "same"), seeded("Bee", "same")],
            [seeded("Ant", "same"), seeded("Cat", "same")],
        ],
        [
            "a proper swap while a seedless namesake of the old device exists",
            [seeded("Lamp", lamp), device("Lamp", { enabled: false }), seeded("New", "id-new")],
            [device("Lamp", { enabled: false }), seeded("New", lamp)],
        ],
    ])("%s", (_label, before, now) => {
        expect(errors(now, before)).toEqual([]);
    });

    it("a pasted name-derived ID blocks until the seedless device is deleted or renamed", () => {
        const before = [device("Lamp"), seeded("New", "id-new")];
        expect(errors([device("Lamp"), seeded("New", lamp)], before)).toHaveLength(1);
        expect(errors([seeded("New", lamp)], before)).toEqual([]);
        expect(errors([device("Other"), seeded("New", lamp)], before)).toEqual([]);
        expect(errors([seeded("New", lamp), device("Lamp")], [seeded("New", "id-new")])).toHaveLength(1);
    });
});

describe("duplicate HomeKit-IDs: a config from another bridge", () => {
    const otherBridge = (native: any): any => {
        native.bridge.username = "11:22:33:44:55:66";
        return native;
    };
    const freshNative = (): any => fixture("a-fresh.v1.expected");
    const pair = (): any[] => [seeded("Ant", "same"), seeded("Bee", "same")];

    it("an imported old config does not block: on a fresh install, over another config, into an empty bridge", () => {
        const imported = (): any => fixture("d-legacy-edge.v1.expected");
        expect(errorsOf(imported(), freshNative())).toEqual([]);
        expect(errorsOf(imported(), fixture("b-typical-bridge.v1.expected"))).toEqual([]);
        expect(errorsOf(imported(), otherBridge(nativeOf([])))).toEqual([]);
    });

    it("an edited username changes nothing: no false error, and a new duplicate still blocks", () => {
        const loaded = nativeOf([...pair(), seeded("Cat", "c")]);
        expect(errorsOf(otherBridge(clone(loaded)), loaded)).toEqual([]);
        const pasted = otherBridge(clone(loaded));
        pasted.bridge.devices[2].hapUuidSeed = "same";
        expect(errorsOf(pasted, loaded)).toHaveLength(1);
    });

    it("importing over the open editor: data is swapped, originalData stays", () => {
        const originalData = nativeOf([seeded("Lamp", "abc")]);
        const onError: unknown[] = [];
        const tree = (data: any): React.JSX.Element => (
            <DeviceTree
                data={data}
                originalData={originalData}
                attr="bridge.devices"
                onChange={() => undefined}
                onError={(_attr, error) => onError.push(error)}
            />
        );
        const view = render(tree(originalData));
        view.rerender(tree(fixture("d-legacy-edge.v1.expected")));
        expect(panel()).toContain("HomeKit-ID used twice");
        expect(onError.filter(Boolean)).toEqual([]);
    });
});

describe("duplicate HomeKit-IDs: the texts", () => {
    it("says which device to rename or delete for a name-derived clash", () => {
        const ident = nativeOf([]).bridge.ident;
        open([seeded("Holder", `${ident}:Lamp`), device("Lamp", { enabled: false })], null);
        expect(panel()).toContain('Rename or delete "Lamp".');
    });

    it('tells two devices of the same name and folder apart by "(disabled)"', () => {
        open(
            [
                seeded("Lamp", "same", { groupString: "EG" }),
                seeded("Lamp", "same", { groupString: "EG", enabled: false }),
            ],
            null,
        );
        expect(panel()).toContain('"Lamp (EG)" and "Lamp (EG) (disabled)"');
    });

    it("adds nothing when the names differ", () => {
        open([seeded("Ant", "same"), seeded("Bee", "same", { enabled: false })], null);
        expect(panel()).toContain('"Ant" and "Bee"');
        expect(panel()).not.toContain("(disabled)");
    });
});
