// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { tokenize } from "./highlight";

const typed = (src: string): string[] =>
    tokenize(src)
        .filter(t => t.type !== "plain")
        .map(t => `${t.type}:${t.text}`);

describe("script tokenizer", () => {
    it("never loses or changes text", () => {
        for (const src of [
            "",
            "return value * 2;",
            "a /* x",
            "'unterminated\nnext",
            "`a${b}",
            "x = /re[/]/g; y = a / b / c",
            "€ ü 0x1F 1e5",
        ]) {
            expect(
                tokenize(src)
                    .map(t => t.text)
                    .join(""),
            ).toBe(src);
        }
    });
    it("keywords, value, numbers", () => {
        expect(typed("return value * 2.5;")).toEqual(["keyword:return", "param:value", "number:2.5"]);
        expect(typed("x.return = a1")).toEqual([]);
    });
    it("keywords inside strings stay strings", () => {
        expect(typed(`return "if value return" + 'a // b';`)).toEqual([
            "keyword:return",
            'string:"if value return"',
            "string:'a // b'",
        ]);
        expect(typed('"a\\"b return"')).toEqual(['string:"a\\"b return"']);
    });
    it("comments", () => {
        expect(typed('a; // return "x"\nreturn 1;')).toEqual(['comment:// return "x"', "keyword:return", "number:1"]);
        expect(typed('/* if\n"x" */ b')).toEqual(['comment:/* if\n"x" */']);
        expect(typed("/* open if")).toEqual(["comment:/* open if"]);
    });
    it("regex versus division", () => {
        expect(typed("return /a\\/b[/]c/gi.test(value)")).toEqual([
            "keyword:return",
            "regex:/a\\/b[/]c/gi",
            "param:value",
        ]);
        expect(typed("x = a / b / c")).toEqual([]);
        expect(typed("(a) / 2 / 1")).toEqual(["number:2", "number:1"]);
    });
    it("template strings, also multi-line", () => {
        expect(typed("return `a ${value} if\nreturn` + 1")).toEqual([
            "keyword:return",
            "string:`a ${value} if\nreturn`",
            "number:1",
        ]);
    });
    it("an unterminated string ends at the line end", () => {
        expect(typed("'abc\nreturn")).toEqual(["string:'abc", "keyword:return"]);
    });
});

describe("pathological input", () => {
    it("many unterminated regex starts stay fast and round-trip", () => {
        // Guard against catastrophic backtracking (quadratic or exponential): at 200k chars a quadratic scan needs
        // about 10^10 steps (measured ~17 s) and an exponential one never finishes, while the linear scan takes
        // tens of ms. A fixed bound with a large margin on both sides (2 s: ~40x above linear, ~8x below quadratic)
        // cannot be tripped by a loaded CI machine, unlike the former 200 ms.
        const src = "/[".repeat(100000);
        const start = performance.now();
        const out = tokenize(src);
        const elapsed = performance.now() - start;
        expect(elapsed).toBeLessThan(2000);
        expect(out.map(t => t.text).join("")).toBe(src);
    });
    it("a backslash before the line end does not run on", () => {
        expect(typed("/a\\\nreturn")).toEqual(["keyword:return"]);
    });
});

describe("highlighter bundle size", () => {
    // The 8 KB gzip budget is per highlighter feature, not for the whole page (other steps grow the bundle
    // legitimately). Method: bundle CodeFrame.tsx together with highlight.ts using esbuild (react, MUI and the i18n
    // module are external: they are already in the page), minify, gzip -9, and assert <= 8 KB.
    it("CodeFrame plus highlighter stay within 8 KB gzipped", async () => {
        const { build } = await import("esbuild");
        const result = await build({
            entryPoints: [resolve(import.meta.dirname, "./CodeFrame.tsx")],
            bundle: true,
            write: false,
            minify: true,
            format: "esm",
            target: "chrome89",
            jsx: "automatic",
            external: ["react", "react/*", "@mui/*", "@emotion/*", "*/i18n"],
            logLevel: "silent",
        });
        const gz = gzipSync(result.outputFiles[0].contents, { level: 9 }).length;
        expect(gz).toBeLessThanOrEqual(8 * 1024);
    });

    it("tokenizes every script of the detection proposals and the config fixtures without loss", () => {
        const scripts = new Set<string>();
        const walk = (node: unknown): void => {
            if (Array.isArray(node)) {
                node.forEach(walk);
            } else if (node && typeof node === "object") {
                for (const [key, value] of Object.entries(node)) {
                    if ((key === "toHomeKit" || key === "toIOBroker") && typeof value === "string") {
                        scripts.add(value);
                    }
                    walk(value);
                }
            }
        };
        for (const dir of ["objects", "configs"]) {
            const base = resolve(import.meta.dirname, "../../../../test/fixtures", dir);
            for (const file of readdirSync(base).filter(f => f.endsWith(".json"))) {
                walk(JSON.parse(readFileSync(resolve(base, file), "utf8")));
            }
        }
        expect(scripts.size).toBeGreaterThan(1);
        for (const src of scripts) {
            expect(
                tokenize(src)
                    .map(t => t.text)
                    .join(""),
            ).toBe(src);
        }
    });
});
