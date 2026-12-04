// Durable Object: live updates for staff screens (admin dashboards, POS).
// Screens hold a WebSocket here; the app publishes a small {topic} event after each database write
// (ticket sale synced, application submitted, record edited…) and the hub fans it out, so open
// dashboards refresh the affected data straight away instead of waiting for a reload.
// Uses the WebSocket Hibernation API, so idle connections don't keep the object in memory.
import { DurableObject } from "cloudflare:workers";

export class LiveHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/publish" && request.method === "POST") {
      const message = await request.text();
      let sent = 0;
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(message);
          sent++;
        } catch {
          // socket already closing; ignore
        }
      }
      return Response.json({ sent });
    }

    if (request.headers.get("Upgrade") === "websocket") {
      if (this.ctx.getWebSockets().length >= 500) return new Response("Too many listeners", { status: 429 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage() {
    // Screens only listen; pings are auto-answered above.
  }

  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, "error");
    } catch {
      // already closed
    }
  }
}
