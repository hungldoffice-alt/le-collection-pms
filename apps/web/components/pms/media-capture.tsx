'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, Circle, RotateCw, Square, Video, X } from 'lucide-react';
import { HK_MAX_MEDIA, HK_MAX_VIDEOS, HK_PHOTO_MAX_EDGE, HK_PHOTO_QUALITY, HK_VIDEO_BITRATE, HK_VIDEO_MAX_SECONDS } from '@lc/shared';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

/**
 * 13/12/2026: chụp ảnh, quay video ngay trên trang rồi tải lên PMS từng tệp (buồng phòng kiểm tra phòng, báo lỗi phòng).
 * - Ảnh: ô chọn tệp `capture="environment"` mở thẳng camera sau; ảnh chụp kiểu này không vào thư viện ảnh của điện thoại.
 *   Thu nhỏ còn cạnh dài 1600 px, JPEG trước khi gửi (ảnh HEIC của iPhone cũng thành JPEG).
 * - Video: trang https có camera trực tiếp thì quay ngay trên trang (tự dừng ở 30 giây, bitrate thấp); trang http thì mở
 *   camera quay video của máy (giới hạn 30 giây kiểm sau khi quay).
 * - Gửi lỗi (mạng yếu) thì thử lại một lần, còn lỗi thì có nút Gửi lại; tệp chưa gửi xong không lưu được.
 */
export type CapturedMedia = { key: string; id?: string; video: boolean; preview: string; status: 'uploading' | 'done' | 'error'; progress: number; error?: string; blob: Blob; name: string };

const liveVideoOk = () => typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, HK_PHOTO_MAX_EDGE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', HK_PHOTO_QUALITY));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

function videoSeconds(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(blob);
    const done = (n: number | null) => {
      URL.revokeObjectURL(url);
      resolve(n);
    };
    v.preload = 'metadata';
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 5000);
    v.src = url;
  });
}

function send(url: string, blob: Blob, name: string, onProgress: (p: number) => void): Promise<{ id: string } | { error: string; network?: boolean }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const fd = new FormData();
    fd.append('file', blob, name);
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: { id?: string; message?: string | string[] } = {};
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        /* thân không phải JSON (Caddy chặn tệp quá cỡ) */
      }
      if (xhr.status === 201 && body.id) resolve({ id: body.id });
      else if (xhr.status === 413) resolve({ error: 'Tệp quá lớn: quay ngắn hơn hoặc chụp ảnh thay video' });
      else resolve({ error: (Array.isArray(body.message) ? body.message[0] : body.message) || `Không gửi được (lỗi ${xhr.status})` });
    };
    xhr.onerror = () => resolve({ error: 'Mất mạng khi gửi', network: true });
    xhr.send(fd);
  });
}

function pickRecorderMime() {
  for (const m of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) if (MediaRecorder.isTypeSupported?.(m)) return m;
  return '';
}

/** Quay video ngay trên trang (https): tự dừng ở HK_VIDEO_MAX_SECONDS giây */
function LiveRecorder({ onDone, onCancel }: { onDone: (b: Blob) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const [secs, setSecs] = useState(0);
  const [recording, setRecording] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => undefined);
        }
      })
      .catch(() => setErr('Không mở được camera: cho phép trang dùng camera, hoặc đóng ứng dụng khác đang dùng camera'));
    return () => {
      live = false;
      if (rec.current?.state === 'recording') rec.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);
  useEffect(() => {
    if (recording && secs >= HK_VIDEO_MAX_SECONDS) rec.current?.stop();
  }, [recording, secs]);
  const start = () => {
    if (!stream.current) return;
    const mimeType = pickRecorderMime();
    const r = new MediaRecorder(stream.current, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: HK_VIDEO_BITRATE });
    const parts: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = () => {
      setRecording(false);
      stream.current?.getTracks().forEach((t) => t.stop());
      onDone(new Blob(parts, { type: (r.mimeType || mimeType || 'video/webm').split(';')[0] }));
    };
    rec.current = r;
    r.start(1000);
    setSecs(0);
    setRecording(true);
  };
  return (
    <div className="space-y-2 rounded-lg border p-2">
      <div className="relative aspect-video overflow-hidden rounded-md bg-black">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        {recording && <span className="absolute left-2 top-2 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold tabular-nums text-destructive-foreground">● {secs}/{HK_VIDEO_MAX_SECONDS} giây</span>}
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      <div className="flex gap-2">
        <button type="button" className={cn(ui.ghost, 'flex-1')} onClick={() => (recording ? rec.current?.stop() : onCancel())}>{recording ? 'Dừng' : 'Bỏ'}</button>
        {!recording && !err && (
          <button type="button" className={cn(ui.primary, 'flex-1 gap-1.5')} onClick={start}>
            <Circle className="size-4 fill-current" aria-hidden />
            Quay
          </button>
        )}
        {recording && (
          <button type="button" className={cn(ui.primary, 'flex-1 gap-1.5')} onClick={() => rec.current?.stop()}>
            <Square className="size-4 fill-current" aria-hidden />
            Xong
          </button>
        )}
      </div>
    </div>
  );
}

export function MediaCapture({ propertyId, roomId, kind, items, onChange, allowVideo = true }: { propertyId: string; roomId: string; kind: 'CHECK' | 'DEFECT'; items: CapturedMedia[]; onChange: (f: (prev: CapturedMedia[]) => CapturedMedia[]) => void; allowVideo?: boolean }) {
  const photoIn = useRef<HTMLInputElement>(null);
  const videoIn = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState(false);
  const [msg, setMsg] = useState('');
  const videos = items.filter((i) => i.video).length;
  const full = items.length >= HK_MAX_MEDIA;
  const url = `/hk/upload?${new URLSearchParams({ property: propertyId, roomId, kind })}`;
  const patch = (key: string, p: Partial<CapturedMedia>) => onChange((prev) => prev.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const upload = async (it: Pick<CapturedMedia, 'key' | 'blob' | 'name'>, retry = true) => {
    patch(it.key, { status: 'uploading', progress: 0, error: undefined });
    let r = await send(url, it.blob, it.name, (progress) => patch(it.key, { progress }));
    if ('error' in r && r.network && retry) r = await send(url, it.blob, it.name, (progress) => patch(it.key, { progress }));
    if ('id' in r) patch(it.key, { status: 'done', id: r.id, progress: 100 });
    else patch(it.key, { status: 'error', error: r.error });
  };
  const add = (blob: Blob, video: boolean, name: string) => {
    const it: CapturedMedia = { key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, video, preview: URL.createObjectURL(blob), status: 'uploading', progress: 0, blob, name };
    onChange((prev) => [...prev, it]);
    void upload(it);
  };
  const onPhoto = async (files: FileList | null) => {
    setMsg('');
    for (const f of Array.from(files ?? []).slice(0, HK_MAX_MEDIA - items.length)) add(await shrinkPhoto(f), false, 'anh.jpg');
    if (photoIn.current) photoIn.current.value = '';
  };
  const onVideo = async (blob: Blob | undefined) => {
    setMsg('');
    if (videoIn.current) videoIn.current.value = '';
    if (!blob) return;
    const s = await videoSeconds(blob);
    if (s !== null && s > HK_VIDEO_MAX_SECONDS + 2) return setMsg(`Video dài ${Math.round(s)} giây: quay lại, tối đa ${HK_VIDEO_MAX_SECONDS} giây`);
    add(blob, true, blob.type.includes('webm') ? 'video.webm' : blob.type.includes('quicktime') ? 'video.mov' : 'video.mp4');
  };
  useEffect(() => () => items.forEach((i) => URL.revokeObjectURL(i.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <ul className="grid grid-cols-4 gap-2 lg:grid-cols-6">
          {items.map((i) => (
            <li key={i.key} className="relative aspect-square overflow-hidden rounded-md border bg-muted">
              {i.video ? <video src={i.preview} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={i.preview} alt="" className="h-full w-full object-cover" />}
              {i.video && <Video className="absolute bottom-1 left-1 size-4 text-white drop-shadow" aria-label="Video" />}
              {i.status === 'uploading' && <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-2xs tabular-nums text-white">{i.progress}%</span>}
              {i.status === 'error' && (
                <button type="button" title={i.error} onClick={() => void upload(i, false)} className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-destructive/80 text-2xs font-medium text-destructive-foreground">
                  <RotateCw className="size-4" aria-hidden />
                  Gửi lại
                </button>
              )}
              <button type="button" aria-label="Bỏ tệp này" onClick={() => { URL.revokeObjectURL(i.preview); onChange((prev) => prev.filter((x) => x.key !== i.key)); }} className="absolute right-0.5 top-0.5 grid size-6 place-items-center rounded-full bg-black/60 text-white">
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.some((i) => i.status === 'error') && <p className="text-sm text-destructive">{items.find((i) => i.status === 'error')?.error}. Bấm vào ô đỏ để gửi lại.</p>}
      {live ? (
        <LiveRecorder onCancel={() => setLive(false)} onDone={(b) => { setLive(false); void onVideo(b); }} />
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={full} className={cn(ui.primary, 'flex-1 gap-1.5')} onClick={() => photoIn.current?.click()}>
            <Camera className="size-4" aria-hidden />
            {/* Máy tính không có camera sau: nút mở hộp chọn tệp */}
            <span className="lg:hidden">Chụp ảnh</span><span className="hidden lg:inline">Chụp / chọn ảnh</span>
          </button>
          {allowVideo && (
            <button type="button" disabled={full || videos >= HK_MAX_VIDEOS} className={cn(ui.ghost, 'flex-1 gap-1.5')} onClick={() => (liveVideoOk() ? setLive(true) : videoIn.current?.click())}>
              <Video className="size-4" aria-hidden />
              Quay video
            </button>
          )}
        </div>
      )}
      <input ref={photoIn} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onPhoto(e.target.files)} />
      <input ref={videoIn} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => void onVideo(e.target.files?.[0])} />
      <p className="text-xs text-muted-foreground">
        Tối đa {HK_MAX_MEDIA} tệp, {HK_MAX_VIDEOS} video, mỗi video {HK_VIDEO_MAX_SECONDS} giây. Ảnh, video gửi thẳng lên PMS, không cần lưu trên điện thoại.
      </p>
      {msg && <p role="status" className="text-sm text-destructive">{msg}</p>}
    </div>
  );
}

/** Tệp đã gửi xong (có id) và còn tệp đang gửi / lỗi không */
export const mediaReady = (items: CapturedMedia[]) => ({ ids: items.filter((i) => i.status === 'done' && i.id).map((i) => i.id!), busy: items.some((i) => i.status !== 'done') });
