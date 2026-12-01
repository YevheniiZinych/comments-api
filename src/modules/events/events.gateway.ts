import { 
  WebSocketGateway, 
  WebSocketServer, 
  OnGatewayConnection, 
  OnGatewayDisconnect,
  SubscribeMessage, 
  ConnectedSocket,
  MessageBody} from '@nestjs/websockets';
import { randomUUID } from 'crypto';
import { type Server, WebSocket } from 'ws';

interface Session {
  id: string;
  username: string | null;
}


@WebSocketGateway({ path: '/ws' })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly sessions = new Map<WebSocket, Session>()

  handleConnection(client: WebSocket) {
    this.sessions.set(client, {
      id: randomUUID(),
      username: null
    })

    this.broadcastPresence();
  }

  handleDisconnect(client: WebSocket) {
    this.sessions.delete(client);
    this.broadcastPresence();
  }

  @SubscribeMessage('presence.join')
  handleJoin(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() data: {username?: string}
  ){
    const session = this.sessions.get(client)

    if(!session) return

    const username = data?.username?.trim().slice(0, 32)

    session.username = username || null

    this.broadcastPresence()
  }

  commentCreated(comment: unknown) {
    this.broadcast({
      event: 'comment.created',
      data: comment,
    });
  }

  private broadcastPresence() {
    const sessions = [...this.sessions.values()]

    this.broadcast({
      event: 'presence.updated',
      data: {
        count: sessions.length,
        sessions,
      },
    });
  }

  private broadcast(message: unknown) {
    const payload = JSON.stringify(message);
    for (const client of this.sessions.keys()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }
}