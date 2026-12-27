import { describe, expect, it } from "vitest";
import type { ICharacteristic } from "@yahka/autoconfig";
import { stateLines } from "./stateLines";

const lines = (inOutFunction: string, inOutParameters: unknown) =>
    stateLines({ inOutFunction, inOutParameters } as unknown as ICharacteristic);

describe("the ioBroker side of a detected characteristic", () => {
    it("shows a constant, one state or several", () => {
        expect(lines("const", 3)).toEqual([{ value: "3", constant: true }]);
        expect(lines("ioBroker", "a.0.b")).toEqual([{ value: "a.0.b" }]);
        expect(lines("ioBroker", ["a", "", "b"])).toEqual([{ value: "a" }, { value: "b" }]);
        expect(lines("x", { read: "a", write: "" })).toEqual([{ label: "read", value: "a" }]);
        expect(lines("x", undefined)).toEqual([]);
    });
});
