/**
 * scaleInt / scaleFloat with bounds stored as text calculate with the numbers.
 */
import assert from "node:assert/strict";
import { describe, it } from "mocha";
import { functionFactory } from "./factory";
import "./register";

const adapter = { log: { debug: () => undefined } } as unknown as ioBroker.Adapter;
const convert = (conversion: string, parameters: unknown) =>
    functionFactory.createConversionFunction(adapter, conversion, parameters)!;
const bounds = (homekitMin: unknown, homekitMax: unknown, iobrokerMin: unknown, iobrokerMax: unknown) =>
    Object.freeze({
        "homekit.min": homekitMin,
        "homekit.max": homekitMax,
        "iobroker.min": iobrokerMin,
        "iobroker.max": iobrokerMax,
    });

describe("scale conversion with text bounds", () => {
    for (const conversion of ["scaleInt", "scaleFloat"]) {
        it(`${conversion}: converts in both directions like with numbers, without a warning or a change of the parameters`, () => {
            const parameters = bounds("0", " 100 ", "0", "255");
            const scale = convert(conversion, parameters);
            assert.equal(scale.toHomeKit(255), 100);
            assert.equal(scale.toIOBroker(100), 255);
            assert.equal(scale.setupWarning, undefined);
            assert.deepEqual(parameters, bounds("0", " 100 ", "0", "255"));
        });
    }

    it("reads negative and decimal texts", () => {
        const scale = convert("scaleFloat", bounds("-10", "10", "0.5", "1.5"));
        assert.equal(scale.toHomeKit(1), 0);
        assert.equal(scale.toIOBroker(10), 1.5);
    });

    for (const text of ["", "  ", "10%", "abc", "Infinity"]) {
        it(`leaves ${JSON.stringify(text)} as it is and warns once`, () => {
            const scale = convert("scaleFloat", bounds(text, "100", 0, text));
            const untouched = convert("scaleFloat", bounds(0, 100, 0, 1));
            assert.equal(
                scale.setupWarning,
                `the conversion "scaleFloat" has no number for homekit.min (${JSON.stringify(text)}), iobroker.max (${JSON.stringify(text)}), so its results may be wrong. Please enter a number for these values of the conversion.`,
            );
            assert.notEqual(scale.toHomeKit(1), untouched.toHomeKit(1));
        });
    }
});
