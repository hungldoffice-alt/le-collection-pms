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
export function useRealtime(opts: {
  rooms: string[];
  handlers: Handlers;
  ticket?: () => Promise<string | null>;
  enabled?: boolean;
  onReconnect?: () => void;
  /** Máy loa thông báo (/loa): vào phòng riêng của máy bằng khoá máy, không dùng token nhân viên */
  speakerKey?: string;
  onSpeakerJoin?: (r: { ok: boolean; error?: string }) => void;
  /** Báo trạng thái kết nối (true = đang nối) */
  onStatus?: (connected: boolean) => void;
}) {
  const handlers = useRef(opts.handlers);
  const onReconnect = useRef(opts.onReconnect);
  const ticket = useRef(opts.ticket);
  handlers.current = opts.handlers;
  onReconnect.current = opts.onReconnect;
  ticket.current = opts.ticket;
  const onSpeakerJoin = useRef(opts.onSpeakerJoin);
  const onStatus = useRef(opts.onStatus);
  onSpeakerJoin.current = opts.onSpeakerJoin;
  onStatus.current = opts.onStatus;
  const speakerKey = opts.speakerKey ?? '';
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
      if (rooms.length) sock.emit('subscribe', { rooms });
      if (speakerKey) sock.emit('speaker', { key: speakerKey }, (r: { ok: boolean; error?: string }) => onSpeakerJoin.current?.(r));
      onStatus.current?.(true);
      if (connectedBefore) onReconnect.current?.();
      connectedBefore = true;
    };
    const onDisconnect = () => onStatus.current?.(false);
    sock.on('connect', onConnect);
    sock.on('disconnect', onDisconnect);
    const bound = eventsKey.split('|').filter(Boolean).map((name) => {
      const fn = (payload: unknown) => handlers.current[name]?.(payload);
      sock.on(name, fn);
      return [name, fn] as const;
    });
    return () => {
      for (const [name, fn] of bound) sock.off(name, fn);
      sock.off('connect', onConnect);
      sock.off('disconnect', onDisconnect);
      sock.disconnect();
    };
  }, [roomsKey, eventsKey, enabled, speakerKey]);
}
