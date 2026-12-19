import type { WebSocket } from "ws";
import type { ClientMessage, ServerMessage } from "../shared/protocol.ts";

export function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/** What a client sent, if it is a message at all: an object that names its type. */
export function parseMessage(text: string): ClientMessage | undefined {
  try {
    const message: unknown = JSON.parse(text);
    return typeof message === "object" && message !== null && typeof (message as { t?: unknown }).t === "string"
      ? (message as ClientMessage)
      : undefined;
  } catch {
    return undefined;
  }
}
