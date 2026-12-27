import assert from "node:assert/strict";
import { videoResolutions } from "./streaming-options";

describe("camera resolutions", () => {
    it("offers everything within the maximum, 15 fps only for the smallest width", () => {
        assert.deepEqual(videoResolutions({ maxWidth: 480, maxHeight: 270, maxFPS: 60 }), [
            [320, 240, 30],
            [320, 240, 15],
            [320, 180, 30],
            [320, 180, 15],
            [480, 270, 30],
        ]);
    });

    it("offers no extra 15 fps entry when the maximum is that low", () => {
        assert.deepEqual(videoResolutions({ maxWidth: 320, maxHeight: 180, maxFPS: 15 }), [[320, 180, 15]]);
        assert.deepEqual(videoResolutions({ maxWidth: 100, maxHeight: 100, maxFPS: 30 }), []);
    });
});
