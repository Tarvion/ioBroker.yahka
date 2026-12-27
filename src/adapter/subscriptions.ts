import type { ISubscriptionRequest, ISubscriptionRequester } from "../adapter";
import type { IInOutChangeNotify } from "../lib/interfaces";
import { convertStateValueToNumber } from "./state-value";

/** True for a function that depends on states and has to hear about their changes (a constant does not). */
export function isSubscriptionRequester(param: object): param is ISubscriptionRequester {
    return (
        (param as Partial<ISubscriptionRequester>).subscriptionRequests !== undefined &&
        (param as Partial<ISubscriptionRequester>).subscriptionRequests instanceof Array
    );
}

/** Makes sure a function hears about every change of its states, and gives it their current values at the start. */
export function subscribeRequests(
    adapter: ioBroker.Adapter,
    stateToEventMap: Map<string, IInOutChangeNotify[]>,
    requester: ISubscriptionRequester,
    changeNotify: IInOutChangeNotify,
): void {
    if (requester.subscriptionRequests.length == 0) {
        return;
    }

    for (const subscriptionRequest of requester.subscriptionRequests) {
        const changeInterceptor = (ioValue: any): void => subscriptionRequest.subscriptionEvent(ioValue, changeNotify);

        if (subscriptionRequest.subscriptionType === "state") {
            let existingArray = stateToEventMap.get(subscriptionRequest.subscriptionIdentifier);
            if (!existingArray) {
                existingArray = [changeInterceptor];
                stateToEventMap.set(subscriptionRequest.subscriptionIdentifier, existingArray);
            } else {
                existingArray.push(changeInterceptor);
            }

            void subscribeAndPrime(adapter, subscriptionRequest, changeInterceptor);
        } else {
            adapter.log.warn(`unknown subscription type: ${subscriptionRequest.subscriptionType}`);
        }
    }
}

async function subscribeAndPrime(
    adapter: ioBroker.Adapter,
    request: ISubscriptionRequest,
    changeInterceptor: (ioValue: any) => void,
): Promise<void> {
    const id = request.subscriptionIdentifier;
    try {
        await adapter.subscribeForeignStatesAsync(id);
        adapter.log.debug(`added subscription for: [${request.subscriptionType}]${id}`);
        const value = await adapter.getForeignStateAsync(id);
        changeInterceptor(convertStateValueToNumber(value));
    } catch (e) {
        adapter.log.error(`could not subscribe to or read [${id}]: ${e instanceof Error ? e.message : String(e)}`);
    }
}
