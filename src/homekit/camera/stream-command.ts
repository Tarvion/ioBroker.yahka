import type { StartStreamRequest } from "@homebridge/hap-nodejs";
import type { Configuration } from "../../shared/config/types";
import { fillPlaceholders } from "./ffmpeg";
import type { SessionInfo } from "./session";

/** Builds the ffmpeg command for a live stream, with sound when it is enabled and requested. */
export function streamArguments(
    config: Configuration.ICameraConfig,
    request: StartStreamRequest,
    sessionInfo: Partial<SessionInfo>,
): string[] {
    const video = fillPlaceholders(config.ffmpegCommandLine.stream, videoParams(config, request, sessionInfo));

    const audioInfo = request.audio;
    if (!config.enableAudio || audioInfo == null) {
        return video;
    }
    const audioParams = {
        source: config.source,
        bitrate: audioInfo.max_bit_rate ?? 16,
        samplerate: audioInfo.sample_rate ?? 16,
        channel: audioInfo.channel ?? 1,
        payloadtype: audioInfo.pt ?? 110,
        targetAddress: sessionInfo.address,
        targetAudioPort: sessionInfo.audioPort,
        targetAudioSsrc: sessionInfo.audioSSRC,
        audiokey: sessionInfo.audioSRTP?.toString("base64"),
    };
    return video.concat(fillPlaceholders(config.ffmpegCommandLine.streamAudio, audioParams));
}

// HomeKit may leave out values; the frame rate is never raised above 30
function videoParams(
    config: Configuration.ICameraConfig,
    request: StartStreamRequest,
    sessionInfo: Partial<SessionInfo>,
): object {
    let width = 1280;
    let height = 720;
    let fps = 30;
    let bitrate = 300;
    const videoInfo = request.video;
    const mtu = videoInfo?.mtu ?? 1316;
    if (videoInfo) {
        width = videoInfo.width ?? width;
        height = videoInfo.height ?? height;
        if (videoInfo.fps !== undefined && videoInfo.fps < fps) {
            fps = videoInfo.fps;
        }
        bitrate = videoInfo.max_bit_rate ?? bitrate;
    }

    return {
        source: config.source,
        codec: config.codec ?? "libx264",
        fps,
        width,
        height,
        bitrate,
        payloadtype: videoInfo?.pt ?? 99,
        videokey: sessionInfo.videoSRTP?.toString("base64"),
        targetAddress: sessionInfo.address,
        targetVideoPort: sessionInfo.videoPort,
        targetVideoSsrc: sessionInfo.videoSSRC,
        mtu,
    };
}
