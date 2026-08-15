import type { AnyDomainEvent, DomainEvent, EventType } from "./events.js";

export type Unsubscribe = () => void;
export type EventHandler<Type extends EventType> = (
  event: DomainEvent<Type>,
) => void | Promise<void>;
export type EventHandlerErrorHandler = (
  error: unknown,
  event: AnyDomainEvent,
) => void | Promise<void>;

export interface EventBus {
  publish(event: AnyDomainEvent): Promise<void>;
  subscribeAll(handler: AnyEventHandler): Unsubscribe;
  subscribe<Type extends EventType>(
    type: Type,
    handler: EventHandler<Type>,
  ): Unsubscribe;
}

export type AnyEventHandler = (event: AnyDomainEvent) => void | Promise<void>;

function defaultHandlerErrorHandler(
  error: unknown,
  event: AnyDomainEvent,
): void {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  process.stderr.write(
    `${JSON.stringify({
      event: "domain_event.handler_failed",
      eventId: event.id,
      eventType: event.type,
      errorName,
    })}\n`,
  );
}

export class InMemoryEventBus implements EventBus {
  private readonly handlers = new Map<EventType, Set<AnyEventHandler>>();
  private readonly allHandlers = new Set<AnyEventHandler>();
  private deliveryTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly onHandlerError: EventHandlerErrorHandler = defaultHandlerErrorHandler,
  ) {}

  publish(event: AnyDomainEvent): Promise<void> {
    const delivery = this.deliveryTail.then(() => this.deliver(event));
    this.deliveryTail = delivery.catch(() => undefined);
    return delivery;
  }

  subscribe<Type extends EventType>(
    type: Type,
    handler: EventHandler<Type>,
  ): Unsubscribe {
    const wrapped: AnyEventHandler = (event) => {
      if (event.type !== type) return;
      return handler(event as DomainEvent<Type>);
    };
    const handlers = this.handlers.get(type) ?? new Set<AnyEventHandler>();
    handlers.add(wrapped);
    this.handlers.set(type, handlers);

    let subscribed = true;
    return () => {
      if (!subscribed) return;
      subscribed = false;
      handlers.delete(wrapped);
      if (handlers.size === 0) this.handlers.delete(type);
    };
  }

  subscribeAll(handler: AnyEventHandler): Unsubscribe {
    this.allHandlers.add(handler);
    let subscribed = true;
    return () => {
      if (!subscribed) return;
      subscribed = false;
      this.allHandlers.delete(handler);
    };
  }

  private async deliver(event: AnyDomainEvent): Promise<void> {
    const handlers = [
      ...(this.handlers.get(event.type) ?? []),
      ...this.allHandlers,
    ];
    for (const handler of handlers) {
      try {
        await handler(event);
      } catch (error) {
        try {
          await this.onHandlerError(error, event);
        } catch {
          // A telemetry sink must not prevent remaining event subscribers.
        }
      }
    }
  }
}
