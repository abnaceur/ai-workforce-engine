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
Jitsi is the first planned adapter; it cannot change the core contract.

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

Feature 49 defines and tests the transport-independent protocol. It does not fake
a connected meeting. Feature 50 supplies the first controlled Jitsi adapter and
its real integration environment; later audio, avatar video, screen sharing, and
turn-management features build on this contract.
