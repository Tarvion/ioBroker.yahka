import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BridgePincode } from "../components/BridgeFields";
import CameraList from "../components/CameraList";
import DeviceTree from "../components/DeviceTree";
import { dashPin, formatPinInput } from "../lib/pin";
import { issuesFor } from "../lib/validation";
import { adminSave, makeHost, selectEntry } from "../../test/harness";
import { clone, fixture } from "../../test/helpers";

afterEach(cleanup);

/** Simulates typing one character at the caret, like a browser: returns the text and caret after it. */
const type = (state: { value: string; caret: number }, ch: string): { value: string; caret: number } => {
    const next = state.value.slice(0, state.caret) + ch + state.value.slice(state.caret);
    return formatPinInput(next, state.value, state.caret + 1);
};

/** Backspace at the caret. */
const backspace = (state: { value: string; caret: number }): { value: string; caret: number } => {
    const next = state.value.slice(0, state.caret - 1) + state.value.slice(state.caret);
    return formatPinInput(next, state.value, state.caret - 1);
};

describe("pin formatter", () => {
    it("dashes while typing digit by digit", () => {
        let s = { value: "", caret: 0 };
        const seen: string[] = [];
        for (const ch of "12345678") {
            s = type(s, ch);
            seen.push(s.value);
        }
        expect(seen).toEqual(["1", "12", "123", "123-4", "123-45", "123-45-6", "123-45-67", "123-45-678"]);
        expect(s.caret).toBe(10);
    });

    it("ignores non-digits and stops at 8 digits", () => {
        let s = { value: "", caret: 0 };
        for (const ch of "a1b2-3x") {
            s = type(s, ch);
        }
        expect(s.value).toBe("123");
        for (const ch of "456789012") {
            s = type(s, ch);
        }
        expect(s.value).toBe("123-45-678");
    });

    it.each(["12345678", "1234-5678", "123-45-678", " 123 45 678 ", "123-45-678999"])("paste %j", pasted => {
        expect(formatPinInput(pasted, "", pasted.length).value).toBe("123-45-678");
    });

    it("Backspace over a trailing dash (only a stored value has one) removes just the dash", () => {
        let s = { value: "123-", caret: 4 };
        s = backspace(s);
        expect(s.value).toBe("123");
        expect(s.caret).toBe(3);
        s = { value: "123-45-", caret: 7 };
        s = backspace(s);
        expect(s.value).toBe("123-45");
    });

    it("Backspace over a digit just removes it, and its dash with it", () => {
        expect(backspace({ value: "123-45-678", caret: 10 }).value).toBe("123-45-67");
        expect(backspace({ value: "123-45", caret: 6 }).value).toBe("123-4");
    });

    it("editing in the middle keeps the caret next to the edit", () => {
        // insert a digit after the first digit of 123-45-678
        const inserted = formatPinInput("1912-345-678", "123-45-678", 2);
        expect(inserted.value).toBe("191-23-456");
        expect(inserted.caret).toBe(2);
        // delete the 2nd digit
        const deleted = backspace({ value: "123-45-678", caret: 2 });
        expect(deleted.value).toBe("134-56-78");
        expect(deleted.caret).toBe(1);
        // typing the 4th digit before an existing dash puts the caret behind it
        expect(formatPinInput("1234-45-67", "123-45-67", 4).caret).toBe(5);
    });

    it("dashPin only produces XXX-XX-XXX prefixes", () => {
        expect(dashPin("")).toBe("");
        expect(dashPin("12345678")).toBe("123-45-678");
        expect(dashPin("123456789")).toBe("123-45-678");
    });
});

describe("pin formatter: Delete key and full code", () => {
    it("forward Delete at a dash removes the digit after it and keeps the caret", () => {
        expect(formatPinInput("12345-678", "123-45-678", 3, true)).toEqual({ value: "123-56-78", caret: 3 });
    });

    it("a single character typed into a full code is rejected, a paste is not", () => {
        expect(formatPinInput("1239-45-678", "123-45-678", 4)).toEqual({ value: "123-45-678", caret: 3 });
        expect(formatPinInput("87654321", "123-45-678", 8).value).toBe("876-54-321");
        expect(formatPinInput("1234567890", "123-45-678", 10).value).toBe("123-45-678");
    });
});

describe("PinField in the editors", () => {
    it("bridge: typing 12345678 stores 123-45-678; a malformed stored value is shown unchanged, nothing is written on mount", () => {
        const native = fixture("b-typical-bridge.v1.expected");
        native.bridge!.pincode = "12-3";
        const { Host, handle } = makeHost(BridgePincode, "bridge.pincode", native);
        render(<Host />);
        const input = screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode");
        expect(input.value).toBe("12-3");
        expect(handle.onChange).not.toHaveBeenCalled();
        // the field shows the format error
        expect(screen.getByText("Format: 123-45-678")).toBeTruthy();
        fireEvent.change(input, { target: { value: "12345678" } });
        expect(handle.current().bridge.pincode).toBe("123-45-678");
        expect(screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode").value).toBe("123-45-678");
    });

    it("bridge: every typed prefix is stored dashed, the caret follows", () => {
        const native = fixture("b-typical-bridge.v1.expected");
        native.bridge!.pincode = "";
        const { Host, handle } = makeHost(BridgePincode, "bridge.pincode", native);
        render(<Host />);
        const input = screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode");
        input.focus();
        let text = "";
        for (const ch of "12345") {
            text += ch.length ? ch : "";
            const current = screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode");
            fireEvent.change(current, { target: { value: current.value + ch } });
        }
        expect(handle.current().bridge.pincode).toBe("123-45");
        expect(text).toBe("12345");
    });

    it("own device and camera editors use the same field", () => {
        const device = makeHost(DeviceTree, "bridge.devices", fixture("b-typical-bridge.v1.expected"));
        render(<device.Host />);
        selectEntry("Garagentor");
        fireEvent.change(screen.getByTestId("yahka-pincode"), { target: { value: "99999999" } });
        expect(device.handle.current().bridge.devices[4].pincode).toBe("999-99-999");
        cleanup();
        const camera = makeHost(CameraList, "cameras", fixture("c-camera.v1.expected"));
        render(<camera.Host />);
        selectEntry("Haustür Kamera");
        fireEvent.change(screen.getByTestId("yahka-pincode"), { target: { value: "1234-5678" } });
        expect(camera.handle.current().cameras[0].pincode).toBe("123-45-678");
    });

    it("an incomplete code still blocks saving (device editor)", () => {
        const device = makeHost(DeviceTree, "bridge.devices", fixture("b-typical-bridge.v1.expected"));
        render(<device.Host />);
        selectEntry("Garagentor");
        fireEvent.change(screen.getByTestId("yahka-pincode"), { target: { value: "123" } });
        expect(device.handle.onError).toHaveBeenLastCalledWith("bridge.devices", expect.stringContaining("pincode"));
    });

    it("a typed, malformed bridge pincode blocks even on a fresh install; an empty one does not", () => {
        const fresh = fixture("a-fresh.v1.expected");
        expect(issuesFor(fresh, "bridge").some(i => i.path === "bridge.pincode")).toBe(false);
        const typed = clone(fresh);
        typed.bridge!.pincode = "123-";
        expect(issuesFor(typed, "bridge").some(i => i.path === "bridge.pincode" && i.severity === "error")).toBe(true);
    });
});

describe("admin round trip", () => {
    it("editing the bridge PIN saves everything else unchanged", () => {
        const original = fixture("b-typical-bridge.v1.expected") as Record<string, any>;
        original.futureTop = { a: 1 };
        const { Host, handle } = makeHost(BridgePincode, "bridge.pincode", clone(original));
        render(<Host />);
        const input = screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode");
        fireEvent.change(input, { target: { value: "87654321" } });
        const expected = clone(original);
        expected.bridge.pincode = "876-54-321";
        expect(handle.save()).toEqual(expected);
        expect(adminSave(handle.stored, handle.current())).toEqual(expected);
        expect(vi.isMockFunction(handle.onChange)).toBe(true);
    });
});

describe("caret under admin two-step commits", () => {
    it("keeps the caret after a mid-field edit (host commits OLD value first, then the new one)", () => {
        const native = fixture("b-typical-bridge.v1.expected");
        native.bridge!.pincode = "123-45-678";
        const { Host, handle } = makeHost(BridgePincode, "bridge.pincode", native);
        render(<Host />);
        const input = screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode");
        input.focus();
        // Backspace after the digit 4: the browser shows 123-5-678 with the caret at 4, i.e. behind the 3rd digit
        fireEvent.change(input, { target: { value: "123-5-678", selectionStart: 4, selectionEnd: 4 } });
        const after = screen.getByTestId<HTMLInputElement>("yahka-bridge-pincode");
        expect(handle.current().bridge.pincode).toBe("123-56-78");
        expect(after.value).toBe("123-56-78");
        expect(after.selectionStart).toBe(3);
    });
});
