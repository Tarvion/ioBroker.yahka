import { numberFromText } from "../../shared/config/scale-number";
import type { IConversionFunction } from "./base";
import { TIOBrokerConversionBase } from "./base";

export interface IIoBrokerConversionScaleParameters {
    "homekit.min": number;
    "homekit.max": number;
    "iobroker.min": number;
    "iobroker.max": number;
}

const SCALE_KEYS = ["homekit.min", "homekit.max", "iobroker.min", "iobroker.max"] as const;

/** Converts between different ranges, for example 0-255 in ioBroker and 0-100 in HomeKit. */
export class TIoBrokerConversion_Scale extends TIOBrokerConversionBase implements IConversionFunction {
    readonly invalidNumberHint = "Please check the minimum and maximum values of the conversion";

    setupWarning?: string;

    static isScaleParameter(parameters: any): parameters is IIoBrokerConversionScaleParameters {
        const castedParam = <IIoBrokerConversionScaleParameters>parameters;
        return (
            castedParam["homekit.min"] !== undefined &&
            castedParam["homekit.max"] !== undefined &&
            castedParam["iobroker.min"] !== undefined &&
            castedParam["iobroker.max"] !== undefined
        );
    }

    constructor(
        adapter: ioBroker.Adapter,
        protected parameters: IIoBrokerConversionScaleParameters,
        protected logName: string,
    ) {
        super(adapter);
        if (!TIoBrokerConversion_Scale.isScaleParameter(parameters)) {
            const missing = SCALE_KEYS.filter(key => (parameters as any)[key] === undefined);
            this.setupWarning = `the conversion "${logName}" has no value for ${missing.join(", ")}, so it converts from 0..1 to 0..1. Please fill in all four values of the conversion (a minimum is usually 0).`;
            this.parameters = {
                "homekit.min": 0,
                "homekit.max": 1,
                "iobroker.min": 0,
                "iobroker.max": 1,
            };
            return;
        }
        this.readTextBounds(parameters, logName);
    }

    /**
     * Turns limits stored as text into numbers, because "0" would otherwise be appended instead of added. The stored
     * config does not change.
     */
    private readTextBounds(stored: IIoBrokerConversionScaleParameters, logName: string): void {
        const bounds = { ...stored };
        const invalid: string[] = [];
        for (const key of SCALE_KEYS) {
            const value: unknown = stored[key];
            if (typeof value !== "string") {
                continue;
            }
            const number = numberFromText(value);
            if (number !== undefined) {
                bounds[key] = number;
            } else {
                invalid.push(`${key} (${JSON.stringify(value)})`);
            }
        }
        this.parameters = bounds;
        if (invalid.length > 0) {
            this.setupWarning = `the conversion "${logName}" has no number for ${invalid.join(", ")}, so its results may be wrong. Please enter a number for these values of the conversion.`;
        }
    }

    public toHomeKit(value: any): number {
        const num: number = TIOBrokerConversionBase.castToNumber(value);
        const homeKitMax = this.parameters["homekit.max"];
        const ioBrokerMax = this.parameters["iobroker.max"];
        const homeKitMin = this.parameters["homekit.min"];
        const ioBrokerMin = this.parameters["iobroker.min"];
        const newValue = ((num - ioBrokerMin) / (ioBrokerMax - ioBrokerMin)) * (homeKitMax - homeKitMin) + homeKitMin;
        this.adapter.log.debug(`${this.logName}: converting value to homekit: ${value} to ${newValue}`);
        return newValue;
    }

    public toIOBroker(value: any): number {
        const num: number = TIOBrokerConversionBase.castToNumber(value);
        const homeKitMax = this.parameters["homekit.max"];
        const ioBrokerMax = this.parameters["iobroker.max"];
        const homeKitMin = this.parameters["homekit.min"];
        const ioBrokerMin = this.parameters["iobroker.min"];
        const newValue = ((num - homeKitMin) / (homeKitMax - homeKitMin)) * (ioBrokerMax - ioBrokerMin) + ioBrokerMin;
        this.adapter.log.debug(`${this.logName}: converting value to ioBroker: ${value} to ${newValue}`);
        return newValue;
    }
}

/** Same as `TIoBrokerConversion_Scale`, for devices that need whole numbers. */
export class TIoBrokerConversion_Scale_Rounded extends TIoBrokerConversion_Scale {
    public toHomeKit(value: any): number {
        return Math.round(super.toHomeKit(value));
    }

    public toIOBroker(value: any): number {
        return Math.round(super.toIOBroker(value));
    }
}
