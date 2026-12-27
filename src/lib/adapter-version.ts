import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Reads the version of yahka, which HomeKit shows as the firmware of the bridge. `dir` is the folder of main.js. */
export function readAdapterVersion(dir: string): string {
    const candidates = [join(dir, "..", "package.json"), join(dir, "package.json")];
    let lastError: unknown;
    for (const file of candidates) {
        try {
            return JSON.parse(readFileSync(file).toString()).version;
        } catch (e) {
            lastError = e;
        }
    }
    throw lastError;
}
