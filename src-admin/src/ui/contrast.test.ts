import { Theme as AdminTheme } from "@iobroker/gui-components";
import { styles as objectBrowser } from "@iobroker/gui-components/build/Components/ObjectBrowser/styles";
import { alpha, decomposeColor, type Theme } from "@mui/material/styles";
import { describe, expect, it } from "vitest";
import { DIMMED, DRAG_CARD_ALPHA, SELECTED_ALPHA, accentColor, statusTextColor } from "./contrast";
import { rowColors } from "./nav/navRowSx";
import { CODE_COLORS } from "./params/highlight";

// WCAG 2.x contrast of the hard-coded and derived colours of the UI against the admin themes.

type Rgb = [number, number, number];

function parts(color: string): [number, number, number, number] {
    const v = decomposeColor(color).values as number[];
    return [v[0], v[1], v[2], v[3] ?? 1];
}

/** a colour drawn over an opaque base */
function flatten(color: string, base: Rgb): Rgb {
    const [r, g, b, a] = parts(color);
    return [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
}
function luminance(rgb: Rgb): number {
    const [r, g, b] = rgb.map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** contrast of `fg` on `bg`; translucent colours are composed over `base` (the page paper) */
function ratio(fg: string | Rgb, bg: string | Rgb, base: Rgb = [255, 255, 255]): number {
    const bgRgb = typeof bg === "string" ? flatten(bg, base) : bg;
    const fgRgb = typeof fg === "string" ? flatten(fg, bgRgb) : fg;
    const [hi, lo] = [luminance(fgRgb), luminance(bgRgb)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
}
const rgbOf = (color: string): Rgb => flatten(color, [255, 255, 255]).map(Math.round) as Rgb;

const THEMES = ["light", "dark", "colored", "blue", "modernLight", "modernDark"] as const;
const themes = THEMES.map(name => [name, AdminTheme(name) as Theme] as const);

const TEXT = 4.5;
const GRAPHIC = 3;

describe.each(themes)('contrast on the admin theme "%s"', (_name, theme) => {
    const p = theme.palette;
    const paper = rgbOf(p.background.paper);
    const base = rgbOf(p.background.default);

    it("script editor: every token colour on the paper", () => {
        const colors = CODE_COLORS[p.mode];
        for (const [token, color] of Object.entries(colors)) {
            expect(ratio(color, paper), token).toBeGreaterThanOrEqual(TEXT);
        }
        expect(ratio(p.text.primary, paper), "plain").toBeGreaterThanOrEqual(TEXT);
        expect(ratio(p.text.secondary, paper), "comment and frame").toBeGreaterThanOrEqual(TEXT);
    });

    it("script editor: line numbers on the gutter", () => {
        const gutter = flatten(p.action.hover, paper);
        expect(ratio(p.text.secondary, gutter, paper)).toBeGreaterThanOrEqual(TEXT);
    });

    it("script editor: the focus ring", () => {
        expect(ratio(p.primary.main, paper)).toBeGreaterThanOrEqual(GRAPHIC);
    });

    it("nav tree: names, captions and markers on a plain row", () => {
        expect(ratio(p.text.primary, base)).toBeGreaterThanOrEqual(TEXT);
        expect(ratio(alpha(p.text.primary, DIMMED), base)).toBeGreaterThanOrEqual(TEXT);
        expect(ratio(p.warning.main, base)).toBeGreaterThanOrEqual(GRAPHIC); // duplicate marker
    });

    // White on the accent colour is below 4.5:1 in some themes. The row must look like admin's own, so it is compared
    // with the object browser and not with the limit.
    it("nav tree: the selected row and the row under the pointer have the colours of the object browser", () => {
        const { selected, hover } = rowColors(theme);
        const admin = objectBrowser.itemSelected(theme) as Record<string, string>;
        const adminHover = (objectBrowser.tableRow(theme) as Record<string, any>)["&:hover"];
        expect(`${selected.bgcolor} !important`).toBe(admin.background);
        expect(`${selected.color} !important`).toBe(admin.color);
        expect(`${hover.bgcolor} !important`).toBe(adminHover.background);
        expect(hover.color).toBe(adminHover.color);
    });

    it("nav tree: the area that takes a dragged row", () => {
        const area = flatten(alpha(p.primary.main, SELECTED_ALPHA), base);
        expect(ratio(p.text.primary, area)).toBeGreaterThanOrEqual(TEXT);
    });

    it("drag card: translucent, its text readable over whatever lies beneath", () => {
        expect(DRAG_CARD_ALPHA).toBe(0.85);
        const fill = alpha(p.background.paper, DRAG_CARD_ALPHA);
        // black and white are the extremes of anything a row can show
        for (const under of [
            [0, 0, 0],
            [255, 255, 255],
        ] as Rgb[]) {
            const card = flatten(fill, under);
            expect(ratio(p.text.primary, card), String(under)).toBeGreaterThanOrEqual(TEXT);
        }
    });

    it("flat section headings (no bar): text on the page, and the splitter handle", () => {
        expect(ratio(p.text.primary, base)).toBeGreaterThanOrEqual(TEXT);
        // the focused / dragged splitter line and the drag grip are graphics
        expect(ratio(accentColor(theme), base)).toBeGreaterThanOrEqual(GRAPHIC);
        expect(ratio(p.text.secondary, base)).toBeGreaterThanOrEqual(GRAPHIC);
    });

    it("chips: default (community, custom) and the outlined status chip", () => {
        const chip = flatten(p.action.selected, paper);
        expect(ratio(p.text.primary, chip, paper)).toBeGreaterThanOrEqual(TEXT);
        expect(ratio(p.text.primary, paper)).toBeGreaterThanOrEqual(TEXT);
        for (const color of ["success", "warning"] as const) {
            expect(ratio(statusTextColor(theme, color), paper), color).toBeGreaterThanOrEqual(TEXT);
        }
    });

    it("validation panel and dialog alerts: text, icon and the monospace path", () => {
        for (const severity of ["error", "warning", "info", "success"] as const) {
            const text =
                p.mode === "light" ? theme.darken(p[severity].light, 0.6) : theme.lighten(p[severity].light, 0.6);
            const bg = rgbOf(
                p.mode === "light" ? theme.lighten(p[severity].light, 0.9) : theme.darken(p[severity].light, 0.9),
            );
            expect(ratio(text, bg), `${severity} text`).toBeGreaterThanOrEqual(TEXT);
            let icon = p[severity].main;
            if (severity === "warning" && p.mode === "light") {
                icon = theme.darken(p.warning.main, 0.25); // alertSx
            }
            expect(ratio(icon, bg), `${severity} icon`).toBeGreaterThanOrEqual(GRAPHIC);
        }
    });
});

describe("script editor palette (pinned)", () => {
    it("keeps the chosen colours", () => {
        expect(CODE_COLORS).toEqual({
            light: { keyword: "#0b5cad", string: "#1b6b24", regex: "#7b2d8e", number: "#a64100", param: "#006080" },
            dark: { keyword: "#6cb8f7", string: "#81c784", regex: "#c3a6f0", number: "#ffb74d", param: "#4fc3f7" },
        });
    });

    it("light colours are at least 4.5:1 on white, dark colours on the three dark papers", () => {
        for (const color of Object.values(CODE_COLORS.light)) {
            expect(ratio(color, [255, 255, 255])).toBeGreaterThanOrEqual(TEXT);
        }
        for (const paper of ["#121212", "#151d21", "#121A26"]) {
            for (const color of Object.values(CODE_COLORS.dark)) {
                expect(ratio(color, rgbOf(paper))).toBeGreaterThanOrEqual(TEXT);
            }
        }
    });

    it("the ratio helper matches known values", () => {
        expect(ratio("#000000", [255, 255, 255])).toBeCloseTo(21, 1);
        expect(ratio("#767676", [255, 255, 255])).toBeCloseTo(4.54, 1);
    });
});
