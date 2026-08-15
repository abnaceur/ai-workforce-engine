# Realtime Gateway

`@1122/realtime` is a Socket.IO transport adapter over the internal `@1122/events` bus. Worker, task, and meeting business logic remain unaware of sockets.

## Connection

The gateway is attached to the API HTTP server and uses WebSocket transport. Clients authenticate during the handshake:

```ts
io(apiUrl, {
  transports: ["websocket"],
  auth: { token: internalRealtimeToken },
});
```

The initial authenticator compares the configured internal secret in constant time. Missing or invalid credentials fail the handshake with `REALTIME_UNAUTHORIZED`. The production API refuses to start its realtime gateway without `WORKFORCE_INTERNAL_SECRET` (minimum 32 characters). Broader user/role authorization belongs to the auth and permission features.

Socket.IO provides automatic client reconnection and protocol heartbeat. The server configures a 10-second ping interval and 5-second timeout.

## Subscriptions

Authenticated clients emit `subscribe` with one of:

```text
worker:{workerId}
task:{taskId}
meeting:{meetingId}
```

IDs must be UUIDs. An optional decimal `afterSequence` requests replay of buffered events newer than that persisted sequence. The acknowledgement reports success and replay count. Events arrive as `domain-event` envelopes.

The gateway:

- derives channels from typed event correlation/data;
- preserves event-bus order;
- suppresses duplicate event IDs;
- keeps a bounded 500-event replay buffer per channel;
- keeps bounded duplicate tracking;
- removes room membership automatically on disconnect.

The replay buffer covers ordinary reconnects within one API process. PostgreSQL `worker_events` remains the durable record. Cross-process fan-out and durable replay will use the later Redis/queue infrastructure; this implementation does not claim multi-instance delivery yet.

## Deployment boundary

The code lives in the separate `apps/realtime` workspace but is composed into the API process so it can consume the production in-memory bus without pretending that memory crosses service boundaries. Its stable adapter can move behind Redis when that infrastructure is introduced.
