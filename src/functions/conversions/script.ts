import type { IConversionFunction } from "./base";
import { TIOBrokerConversionBase } from "./base";

/** a user script compiled with `new Function` */
type TScriptFunction = (value: any) => any;

export interface IIoBrokerConversionScriptParameters {
    toHomeKit: string;
    toIOBroker: string;
}

/** Runs the user's own JavaScript when no built-in conversion fits. The script may throw; the callers handle that. */
export class TIoBrokerConversion_Script extends TIOBrokerConversionBase implements IConversionFunction {
    static isScriptParameter(parameters: any): parameters is IIoBrokerConversionScriptParameters {
        const castedParam = <IIoBrokerConversionScriptParameters>parameters;
        return castedParam.toHomeKit !== undefined && castedParam.toIOBroker !== undefined;
    }

    static create(adapter: ioBroker.Adapter, parameters: any): IConversionFunction {
        let params: IIoBrokerConversionScriptParameters;
        if (TIoBrokerConversion_Script.isScriptParameter(parameters)) {
            params = parameters;
        } else {
            params = {
                toHomeKit: "return value",
                toIOBroker: "return value",
            };
        }
        return new TIoBrokerConversion_Script(adapter, params);
    }

    private toHKFunction: TScriptFunction;
    private toIOFunction: TScriptFunction;

    constructor(
        adapter: ioBroker.Adapter,
        protected parameters: IIoBrokerConversionScriptParameters,
    ) {
        super(adapter);
        this.toHKFunction = new Function("value", this.parameters.toHomeKit) as TScriptFunction;
        this.toIOFunction = new Function("value", this.parameters.toIOBroker) as TScriptFunction;
    }

    toHomeKit(value: any): any {
        const newValue = this.toHKFunction(value);
        this.adapter.log.debug(`script: converting value to homekit: ${value} to ${newValue}`);
        return newValue;
    }
    toIOBroker(value: any): any {
        const newValue = this.toIOFunction(value);
        this.adapter.log.debug(`script: converting value to ioBroker: ${value} to ${newValue}`);
        return newValue;
    }
}
