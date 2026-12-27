/** Creates the HomeKit identity of new and copied devices. Existing devices are never touched. */

/** Gives secure random bytes, or throws when the browser has none. */
export type RandomBytes = (length: number) => Uint8Array;

/** Length of the random part. That is enough, because it is also compared with the ones in use. */
const SEED_BYTES = 4;

/**
 * Creates the identity of a new device. It is random, so the device can be renamed later without losing its room and
 * automations. Undefined when the browser has no secure random numbers.
 */
export function createRandomSeed(
    ident: string,
    random: RandomBytes | undefined,
    taken: Iterable<string>,
): string | undefined {
    const used = new Set(taken);
    for (let attempt = 0; random && attempt < 10; attempt++) {
        let bytes: Uint8Array;
        try {
            bytes = random(SEED_BYTES);
        } catch {
            return undefined;
        }
        if (bytes.length !== SEED_BYTES) {
            return undefined;
        }
        const seed = `${ident}:${Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("")}`;
        if (!used.has(seed)) {
            return seed;
        }
    }
    return undefined;
}

/** Lists the identities already in use, so that a new device never gets one of them. */
export function seedsOf(devices: readonly unknown[]): string[] {
    return devices.flatMap(d => {
        const seed = typeof d === "object" && d !== null ? (d as { hapUuidSeed?: unknown }).hapUuidSeed : undefined;
        return typeof seed === "string" && seed !== "" ? [seed] : [];
    });
}
