import type { WebSocket } from "ws";
import type { ClientMessage, ServerMessage } from "../shared/protocol.ts";

export function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/** What the relay understood of a client's message; `unknown` stands for a type it does not have, which a newer page may send. */
export type Received = ClientMessage | { t: "unknown" };

/**
 * What a client sent, with every field checked and nothing else kept, so the rest of the relay can rely on the types.
 * Undefined if it is malformed: no object that names its type, or a field that is missing or of another type.
 */
export function parseMessage(text: string): Received | undefined {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof message !== "object" || message === null) return undefined;
  const { t, board, verifier, client, create, token, data, upTo, id } = message as Record<string, unknown>;
  if (typeof t !== "string") return undefined;
  switch (t) {
    case "hello":
      if (typeof board !== "string" || typeof verifier !== "string" || typeof client !== "number") return undefined;
      return { t, board, verifier, client, create: create === true, token: typeof token === "string" ? token : undefined };
    case "update":
    case "awareness":
      return typeof data === "string" ? { t, data } : undefined;
    case "compact":
      return typeof upTo === "number" && typeof data === "string" ? { t, upTo, data } : undefined;
    case "delete":
      return { t };
    case "flush":
      return typeof id === "string" ? { t, id } : undefined;
    default:
      return { t: "unknown" };
  }
}
