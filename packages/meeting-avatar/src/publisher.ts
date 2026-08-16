import type {
  MeetingAvatarVideoPublication,
  MeetingAvatarVideoPublisher,
  PublishMeetingAvatarVideoRequest,
} from "./contracts.js";
import { MeetingAvatarVideoError } from "./errors.js";

export class RtpSenderMeetingAvatarVideoPublisher implements MeetingAvatarVideoPublisher {
  private activeTrack?: MediaStreamTrack;

  constructor(private readonly sender: RTCRtpSender) {}

  async publish(
    request: PublishMeetingAvatarVideoRequest,
  ): Promise<MeetingAvatarVideoPublication> {
    if (request.track.kind !== "video" || request.track.readyState !== "live")
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_VALIDATION",
        "Meeting avatar video track is invalid",
      );
    try {
      await this.sender.replaceTrack(request.track);
    } catch {
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_PUBLISH_FAILED",
        "Meeting camera track replacement failed",
        true,
      );
    }
    this.activeTrack = request.track;
    let stopped = false;
    return Object.freeze({
      stop: async () => {
        if (stopped) return;
        stopped = true;
        if (this.activeTrack !== request.track) return;
        try {
          await this.sender.replaceTrack(null);
        } catch {
          throw new MeetingAvatarVideoError(
            "MEETING_AVATAR_VIDEO_PUBLISH_FAILED",
            "Meeting camera track removal failed",
            true,
          );
        } finally {
          this.activeTrack = undefined;
        }
      },
    });
  }
}
