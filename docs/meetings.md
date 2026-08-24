# Meetings

`@1122/meeting-protocol` is the provider-independent boundary for meeting
participation. Worker business logic depends on `MeetingCoordinator` and
`MeetingProvider`; it does not import Jitsi, Google Meet, Playwright, WebRTC, or
provider SDK types.

## Provider contract

A provider declares stable capabilities and implements:

```text
join
leave
mute
unmute
startCamera
stopCamera
shareScreen
stopScreenShare
```

The connection returned by a provider contains only stable identifiers,
timestamps, and bounded metadata. Meeting credentials are referenced by an
opaque `credentialHandle`; raw passwords or tokens do not belong in meeting
requests, worker prompts, events, or returned session views.

Screen sources are typed as workstation, browser, presentation, or application
references. Media-track and provider transport mechanics remain inside adapters.
Jitsi is the first production adapter; it cannot change the core contract.

## Jitsi adapter

`@1122/jitsi-adapter` implements the provider contract with Jitsi's supported
IFrame External API in an isolated Playwright browser context. The adapter:

- allowlists meeting origins and validates room names;
- resolves opaque credential handles only at the provider boundary;
- joins with microphone and camera devices under an abortable timeout;
- controls audio, camera, and explicitly allowed screen-source kinds;
- exposes participant, media-availability, and mute-state metadata;
- owns sessions by worker and redacts upstream exception details; and
- closes both browser context and process when leaving.

The runtime starts muted and with video stopped. A coordinator permission check
must succeed before either track can be enabled. Screen capture remains disabled
unless both the provider and an exact approved share-target registry enable it.

The integration suite starts an anonymous, repository-owned four-service Jitsi
10978 environment (web, Prosody, Jicofo, and JVB). Service passwords are random
per run and are never stored in the fixture. Two independent browser participants
must join the same room, discover each other, report real microphone/camera
availability, unmute their tracks, and leave. The suite never contacts a public
Jitsi deployment or another project's environment.

The fixture waits for all service health checks and for Jicofo to report one
operational bridge. The browser host is established through an inert same-origin
resource before the External API is mounted, avoiding the navigation race caused
by using Jitsi's application root as the host document. Integration files run
serially because the suite contains several independent Docker and Chromium
boundaries whose concurrent resource pressure can terminate otherwise healthy
browser processes.

## Coordination and permissions

Every operation passes through a required `MeetingAuthorizer`. The exported
default authorizer denies every action. Permissions distinguish join, leave,
mute, unmute, camera start/stop, and screen share start/stop. A session is owned
by one worker, and cross-worker lookups return the same not-found result as a
missing session.

The coordinator validates URLs, metadata, provider descriptors, capabilities,
provider responses, and screen sources. It prevents concurrent duplicate joins,
applies bounded abortable timeouts, updates local state only after the provider
succeeds, and redacts provider exception messages. Successful lifecycle changes
emit provider-neutral `meeting.joined` and `meeting.left` events.

## Current boundary

Feature 50 supplies a real controlled Jitsi session and provider controls.
Features 51–54 add audio, turn arbitration, avatar camera video, and approved
screen sharing as independent layers. Presentation-mode orchestration remains a
separate Feature 55 concern.

## Meeting audio pipeline

`@1122/meeting-audio` connects a meeting media transport to the existing voice
conversation pipeline. It accepts ordered signed-16-bit PCM frames with explicit
meeting, participant, timestamp, sample-rate, channel, and provenance metadata.
An energy VAD groups each participant's frames into bounded utterances. Complete
utterances enter the canonical STT, persisted conversation, agent reasoning, and
TTS flow with `source.kind = meeting` and the source participant preserved as
speaker metadata. Synthesized audio is streamed back through the meeting
transport rather than buffered in orchestration memory.

Sessions enforce one pipeline per meeting, strictly increasing per-participant
sequences, bounded utterance duration and queue depth, cancellation, and clean
restart after stop or failure. Different participants have independent VAD
buffers, so their raw frames are never combined into one transcription.

Feedback prevention is explicit and deny-oriented: worker-owned and transport-
tagged loopback frames are rejected before VAD; all incoming frames are suppressed
while synthesized audio is playing; and a configurable post-playback guard covers
device/transport tail latency. The turn manager adds controlled full-duplex
interruption and arbitration on top of this safe half-duplex baseline.

## Meeting turn management

`@1122/meeting-turns` is the speaker-aware response arbiter. Each meeting moves
through `listening`, `thinking`, `requesting-turn`, and `speaking`. A response
receives a one-use permit only after the configured remote-silence threshold.
Concurrent response requests are bounded and granted FIFO, so Mounir does not
talk over participants or emit several responses at once.

Incoming VAD decisions include the provider participant identifier when speaker
metadata is available. Brief noise never interrupts output: one participant must
produce a configurable duration of consecutive speech before interruption is
requested, and silence resets that accumulator. Once sustained speech is
confirmed, only the current playback controller and voice turn are cancelled;
the meeting session remains active and the interrupter's audio becomes the next
utterance. Local loopback can never request an interruption because it is rejected
before the turn arbiter.

State changes, queue positions, and interruption requests are typed events with
worker/meeting/response correlation. They deliberately exclude transcripts and
audio content.

## Meeting avatar video

`@1122/meeting-avatar` publishes an existing avatar renderer canvas through a
provider-neutral `MeetingAvatarVideoPublisher`. The browser bridge copies the
portrait renderer into a dedicated, opaque 16:9 relay canvas so the avatar scene
is preserved while the meeting receives a genuine 1280×720 video track. The
relay uses `captureStream(30)` and an RTP publisher swaps that track onto a
standard `RTCRtpSender`; it never imports Three.js or a meeting provider SDK.

The production profile starts at 720p/30 FPS. Sustained renderer pressure steps
down through 540p/24 FPS and 360p/15 FPS, updates the relay dimensions and track
constraints, and emits a typed adaptation event. Transient low samples do not
change the profile. Stop and failed publication paths abort the publisher, stop
all media tracks, cancel the animation pump, and remove the RTP sender track.

Avatar Lab exposes the complete boundary as a real local WebRTC participant:
the active Three.js canvas becomes the source track, a second peer connection
receives decoded moving frames, and meeting camera mode is selected while the
track is live. The browser acceptance test requires a live remote track, three
decoded frames, and a valid adaptive 16:9 participant video before considering
the feature operational. The UI separately verifies that publication begins at
the requested 1280×720 profile.

## Approved screen sharing

`@1122/meeting-screen-share` is the fail-closed target and frame boundary. An
operator must register an exact source ID, source kind, owning worker, enabled
state, classification, and frame factory. Only `shareable` targets authorize;
`protected`, disabled, missing, kind-mismatched, and cross-worker targets are
indistinguishable denials. The meeting coordinator also requires the independent
`meeting.screen.share` permission before consulting this target policy. Without
a configured source authorizer, every screen target is denied.

The registry supports workstation desktops, worker browsers, presentations, and
specific applications through the same frame-source contract. The workstation
factory opens the authenticated short-lived stream from Feature 48, rate-limits
reads, validates ownership, target, media type, dimensions, byte limits, and
timestamps, and stops the stream on close. Provider credentials never enter a
source ID or frame.

When Jitsi sharing starts, its isolated browser requests the first approved
frame before enabling the provider track. Frames render onto a full-window
canvas titled for Chromium's preapproved capture source, and Jitsi's supported
share command publishes that surface. Malformed frames, protected targets,
source failure, and capture-selection failure all fail closed with redacted
errors. Ending the share aborts the frame pump, stops the manager stream, removes
the surface, and confirms the Jitsi share state. Typed start/stop events contain
only IDs and target kind.
