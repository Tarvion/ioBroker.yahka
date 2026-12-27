// Shared by the scale conversion and its validation, so that the log and the editor agree with the runtime.

/** Reads a scale limit that was stored as text; undefined when it is not a number. */
export function numberFromText(text: string): number | undefined {
    const number = Number(text);
    return text.trim() !== "" && Number.isFinite(number) ? number : undefined;
}
