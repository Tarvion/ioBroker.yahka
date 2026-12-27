// The one new item of the New device modal, appended to the list: a camera, the detected device or an empty one.
import {
    applyProposals,
    createEmptyDevice,
    createRandomSeed,
    deviceIdentity,
    isComplete,
    seedsOf,
    type IDeviceIdentity,
    type IProposal,
} from "@yahka/autoconfig";
import type { IDetection } from "../../lib/detect";
import { browserRandomBytes, CAMERA_SEED_PREFIX } from "../../lib/identity";
import { hasObject } from "./newDeviceValues";

type Node = Record<string, any>;

export type ICreatedItem = { ok: true; items: Node[]; created: Node } | { ok: false; noRandom: boolean };

export function newCamera(items: readonly Node[], base: Node, name: string, room: string): ICreatedItem {
    const hapUuidSeed = createRandomSeed(CAMERA_SEED_PREFIX, browserRandomBytes, seedsOf(items));
    if (!hapUuidSeed) {
        return { ok: false, noRandom: true };
    }
    const camera = { ...base, name, hapUuidSeed, ...(room !== "" ? { groupString: room } : {}) };
    return { ok: true, items: [...items, camera], created: camera };
}

/** what an empty device takes over from the picked object */
function identityOf(detection: IDetection | undefined): IDeviceIdentity | undefined {
    return hasObject(detection) ? deviceIdentity(detection.scopeId, detection.objects, detection.values) : undefined;
}

/** Creates the device: the suggested one when it is complete, otherwise an empty one. */
export function newDevice(
    data: Node,
    name: string,
    room: string,
    proposal: IProposal | undefined,
    detection: IDetection | undefined,
): ICreatedItem {
    const result =
        proposal && isComplete(proposal)
            ? applyProposals(data, [{ ...proposal, name, room }], { random: browserRandomBytes })
            : createEmptyDevice(data, name, room, {
                  random: browserRandomBytes,
                  identity: identityOf(detection),
              });
    if (result.ok === false) {
        return { ok: false, noRandom: result.error === "no-secure-random" };
    }
    return { ok: true, items: result.native.bridge?.devices ?? [], created: result.added[0] };
}
