import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

/**
 * Kênh realtime (socket.io, namespace /realtime). Màn hình lễ tân, màn hình QR của khách và app buồng phòng
 * đăng ký theo phòng ("folio:<id>", "pay:<payment_ref>", "property:<id>") để nhận sự kiện ngay khi có biến động.
 * Chạy nhiều tiến trình API thì gắn Redis adapter (giai đoạn sau).
 */
@WebSocketGateway({ namespace: '/realtime', cors: { origin: process.env.WEB_ORIGIN?.split(',') ?? ['http://localhost:3000'] } })
export class RealtimeGateway {
  @WebSocketServer() server?: Server;

  @SubscribeMessage('subscribe')
  subscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: { rooms?: string[] }) {
    const rooms = (body?.rooms ?? []).filter((r) => typeof r === 'string' && /^(folio|pay|property):[A-Za-z0-9_-]{1,64}$/.test(r)).slice(0, 10);
    void socket.join(rooms);
    return { joined: rooms };
  }

  emit(rooms: string[], event: string, payload: unknown) {
    if (!this.server || rooms.length === 0) return;
    this.server.to(rooms).emit(event, JSON.parse(JSON.stringify(payload)));
  }
}
