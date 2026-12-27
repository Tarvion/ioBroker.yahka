import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BridgeIdentAction } from "./BridgeFields";
import { issuesFor } from "../lib/validation";
import { makeHost } from "../../test/harness";
import { clone, fixture } from "../../test/helpers";

afterEach(cleanup);

const withIdent = (ident: unknown, firstTimeInitialized = true) => {
    const native = clone(fixture("b-typical-bridge.v1.expected"));
    if (ident === undefined) {
        delete (native.bridge as { ident?: string }).ident;
    } else {
        (native.bridge as { ident?: unknown }).ident = ident;
    }
    native.firstTimeInitialized = firstTimeInitialized;
    return native;
};
const open = (native: Record<string, any>, extra: { instance?: number } = { instance: 3 }) => {
    const host = makeHost(BridgeIdentAction, "bridge.identAction", native, { extra });
    render(<host.Host />);
    return host.handle;
};

describe("Generate new identifier", () => {
    it("is hidden when an ident exists, also an empty or whitespace one (valid for the backend)", () => {
        for (const ident of ["Yahka-0", "", "   "]) {
            const { unmount } = render(<></>);
            unmount();
            cleanup();
            open(withIdent(ident));
            expect(screen.queryByTestId("yahka-ident-generate")).toBeNull();
        }
    });

    it("is hidden before the first start", () => {
        open(withIdent(undefined, false));
        expect(screen.queryByTestId("yahka-ident-generate")).toBeNull();
    });

    it("is hidden when the instance is unknown", () => {
        open(withIdent(undefined), {});
        expect(screen.queryByTestId("yahka-ident-generate")).toBeNull();
    });

    it("is visible when the ident is absent, the adapter has started and the instance is known", () => {
        open(withIdent(undefined), { instance: 0 });
        expect(screen.getByTestId("yahka-ident-generate")).toBeTruthy();
    });

    it("the validator agrees: only a non-string ident is an error", () => {
        for (const [ident, flagged] of [
            [undefined, true],
            ["", false],
            ["  ", false],
            ["Yahka-0", false],
        ] as const) {
            const native = withIdent(ident);
            expect(issuesFor(native, "bridge").some(i => i.code === "bridge-ident-missing")).toBe(flagged);
        }
    });

    it("Cancel writes nothing; the dialog does not claim a new bridge", () => {
        const handle = open(withIdent(undefined));
        fireEvent.click(screen.getByTestId("yahka-ident-generate"));
        const dialog = screen.getByTestId("yahka-confirm");
        expect(dialog.textContent).toContain("Yahka-3");
        expect(dialog.textContent).toContain("don't remove it");
        expect(dialog.textContent).not.toMatch(/new bridge|remove the old|re-add/i);
        fireEvent.click(within(dialog).getByText("Cancel"));
        expect(handle.onChange).not.toHaveBeenCalled();
        expect(screen.queryByTestId("yahka-confirm")).toBeNull();
    });

    it("Confirm writes one full native with the fresh-install ident and clears the error", () => {
        const native = withIdent(undefined);
        expect(issuesFor(native, "bridge").some(i => i.code === "bridge-ident-missing")).toBe(true);
        const handle = open(native);
        fireEvent.click(screen.getByTestId("yahka-ident-generate"));
        fireEvent.click(within(screen.getByTestId("yahka-confirm")).getByText("Generate"));
        expect(handle.onChange).toHaveBeenCalledTimes(1);
        const written = handle.onChange.mock.calls[0][0] as Record<string, any>;
        expect(written.bridge.ident).toBe("Yahka-3");
        expect(written.bridge.devices).toEqual(native.bridge!.devices);
        expect(written.configVersion).toBe(native.configVersion);
        expect(issuesFor(written as never, "bridge").some(i => i.code === "bridge-ident-missing")).toBe(false);
        expect(screen.queryByTestId("yahka-ident-generate")).toBeNull();
    });
});
