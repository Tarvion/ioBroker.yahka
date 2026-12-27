import { I18n } from "@iobroker/gui-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t, translations } from "./i18n";

function lang(code: string | undefined): void {
    vi.spyOn(I18n, "getLanguage").mockReturnValue(code);
}

afterEach(() => {
    vi.restoreAllMocks();
    delete translations.en.__probe;
});

describe("t()", () => {
    const key = Object.keys(translations.en).find(k => translations.de[k] !== translations.en[k])!;

    it("uses the current language", () => {
        lang("de");
        expect(t(key)).toBe(translations.de[key]);
    });

    it("falls back to en for an unknown language", () => {
        lang("xx");
        expect(t(key)).toBe(translations.en[key]);
    });

    it("falls back to en for a key only present in en", () => {
        translations.en.__probe = "probe text";
        lang("de");
        expect(t("__probe")).toBe("probe text");
    });

    it("returns an unknown key and warns once", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect(t("no.such.key.once")).toBe("no.such.key.once");
        expect(t("no.such.key.once")).toBe("no.such.key.once");
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it("fills %s positionally and keeps surplus placeholders", () => {
        expect(t("%s/%s", "a", 1)).toBe("a/1");
        expect(t("%s/%s", "a")).toBe("a/%s");
    });

    it("substitutes in one pass", () => {
        expect(t("{a} %s", "p", { a: "%s {b}" })).toBe("%s {b} p");
    });

    it("does not resolve inherited names", () => {
        expect(t("{constructor}", {})).toBe("{constructor}");
    });

    it("has 11 languages", () => {
        expect(Object.keys(translations)).toHaveLength(11);
    });
});
