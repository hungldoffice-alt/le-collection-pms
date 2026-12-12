'use client';
import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_ORIGIN } from './api';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handlers = Record<string, (payload: any) => void>;

/**
 * Phase 36: một chỗ duy nhất mở WebSocket realtime trên web. Mỗi sự kiện đăng ký đúng một hàm bọc cố định và gỡ
 * đúng hàm đó (socket.off(event, fn)) khi rời màn hình, rồi ngắt kết nối. Hàm xử lý mới nhất đọc qua ref nên
 * render lại không đăng ký thêm lần nữa: lễ tân mở màn hình cả ca 8 tiếng không bị nhân đôi sự kiện, không rò bộ nhớ.
 * scripts/check-web-listeners.mjs chặn gọi io() ở chỗ khác.
 */
export function useRealtime(opts: { rooms: string[]; handlers: Handlers; ticket?: () => Promise<string | null>; enabled?: boolean; onReconnect?: () => void }) {
  const handlers = useRef(opts.handlers);
  const onReconnect = useRef(opts.onReconnect);
  const ticket = useRef(opts.ticket);
  handlers.current = opts.handlers;
  onReconnect.current = opts.onReconnect;
  ticket.current = opts.ticket;
  const roomsKey = opts.rooms.join('|');
  const eventsKey = Object.keys(opts.handlers).sort().join('|');
  const enabled = opts.enabled ?? true;

  useEffect(() => {
    if (!enabled) return;
    const rooms = roomsKey.split('|').filter(Boolean);
    const sock: Socket = io(`${API_ORIGIN}/realtime`, {
      transports: ['websocket'],
      // Mỗi lần (kết nối lại) lấy vé mới, không đưa token đăng nhập xuống trình duyệt
      ...(ticket.current ? { auth: (cb: (d: { token: string | null }) => void) => void ticket.current!().then((token) => cb({ token })) } : {}),
    });
    let connectedBefore = false;
    const onConnect = () => {
      sock.emit('subscribe', { rooms });
      if (connectedBefore) onReconnect.current?.();
      connectedBefore = true;
    };
    sock.on('connect', onConnect);
    const bound = eventsKey.split('|').filter(Boolean).map((name) => {
      const fn = (payload: unknown) => handlers.current[name]?.(payload);
      sock.on(name, fn);
      return [name, fn] as const;
    });
    return () => {
      for (const [name, fn] of bound) sock.off(name, fn);
      sock.off('connect', onConnect);
      sock.disconnect();
    };
  }, [roomsKey, eventsKey, enabled]);
}
