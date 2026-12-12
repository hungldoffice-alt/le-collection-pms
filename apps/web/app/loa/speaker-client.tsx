'use client';
import * as React from 'react';
import { Megaphone, Volume2, Wifi, WifiOff } from 'lucide-react';
import { fmtTime, splitForSpeech } from '@lc/shared';
import { playChime, playUrgent, unlockAudio } from '@/components/pms/chime';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';
import { pairStatus, requestPairCode, speakerAck, speakerHeartbeat, speakerMe, speakerPending, type Announce, type SpeakerConfig } from './actions';

/**
 * Loa thông báo: máy đặt ở bếp, buồng phòng, sảnh… cắm ampli, mở trang này cả ngày.
 * Lần đầu: hiện mã 6 số, quản lý nhập mã trong PMS để nhận máy. Sau đó máy giữ khoá riêng (localStorage),
 * nhận thông báo qua kết nối realtime, kêu chuông rồi đọc bằng giọng tiếng Việt có sẵn của máy (chữ không gửi ra ngoài).
 * Mất mạng: tự nối lại và phát bù thông báo còn hạn. Trình duyệt chỉ cho phát tiếng sau một lần chạm: bấm "Bắt đầu phát".
 */

const STORE = 'lc_speaker';
const PAIR = 'lc_speaker_pair';
const PREFS = 'lc_speaker_prefs';

type Stored = { speakerId: string; secret: string };
type PendingPair = { requestId: string; code: string; secret: string; expiresAt: string };
type Prefs = { voiceURI: string; rate: number; volume: number; chime: boolean };
type Played = Announce & { at: string; ok: boolean };

const read = <T,>(k: string): T | null => {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};
const write = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* bỏ qua */
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isVi = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-').startsWith('vi');
/** Giọng "Online (Natural)" của Edge, giọng mạng của Chrome: chữ được gửi lên máy chủ của hãng để đọc */
const isOnline = (v: SpeechSynthesisVoice) => !v.localService || /online|natural/i.test(v.name);

function useVoices() {
  const [voices, setVoices] = React.useState<SpeechSynthesisVoice[]>([]);
  React.useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const load = () => setVoices(synth.getVoices());
    load();
    synth.addEventListener('voiceschanged', load);
    return () => synth.removeEventListener('voiceschanged', load);
  }, []);
  return voices;
}

function defaultVoice(voices: SpeechSynthesisVoice[]) {
  return voices.find((v) => isVi(v) && !isOnline(v)) ?? null;
}

export function SpeakerClient() {
  const [phase, setPhase] = React.useState<'loading' | 'pairing' | 'ready'>('loading');
  const [key, setKey] = React.useState('');
  const [config, setConfig] = React.useState<SpeakerConfig | null>(null);
  const [pair, setPair] = React.useState<PendingPair | null>(null);
  const [error, setError] = React.useState('');

  const forget = React.useCallback(() => {
    write(STORE, null);
    setKey('');
    setConfig(null);
    setPhase('pairing');
  }, []);

  const loadConfig = React.useCallback(async (k: string) => {
    const r = await speakerMe(k);
    if (r.data) {
      setConfig(r.data);
      setPhase('ready');
      setError('');
    } else if (r.status === 401) {
      forget();
    } else {
      // mất mạng lúc mở máy: vẫn chờ, thử lại sau
      setError(r.error ?? 'Chưa kết nối được máy chủ PMS');
      setPhase('ready');
    }
  }, [forget]);

  React.useEffect(() => {
    const s = read<Stored>(STORE);
    if (s?.speakerId && s.secret) {
      const k = `${s.speakerId}.${s.secret}`;
      setKey(k);
      void loadConfig(k);
    } else setPhase('pairing');
  }, [loadConfig]);

  // ---- ghép máy: xin mã 6 số, hỏi lại 3 giây một lần tới khi quản lý nhập mã
  React.useEffect(() => {
    if (phase !== 'pairing') return;
    let stop = false;
    const fresh = async () => {
      const r = await requestPairCode(navigator.userAgent);
      if (stop) return;
      if (r.data) {
        write(PAIR, r.data);
        setPair(r.data);
        setError('');
      } else setError(r.error ?? 'Không xin được mã ghép');
    };
    const saved = read<PendingPair>(PAIR);
    if (saved && new Date(saved.expiresAt).getTime() > Date.now() + 30_000) setPair(saved);
    else void fresh();
    const timer = setInterval(async () => {
      const p = read<PendingPair>(PAIR);
      if (!p) return void fresh();
      const r = await pairStatus(p.requestId, p.secret);
      if (stop) return;
      if (r.data?.status === 'PAIRED' && r.data.speakerId) {
        write(STORE, { speakerId: r.data.speakerId, secret: p.secret });
        write(PAIR, null);
        const k = `${r.data.speakerId}.${p.secret}`;
        setKey(k);
        void loadConfig(k);
      } else if (r.data?.status === 'EXPIRED' || r.data?.status === 'REVOKED' || r.status === 401) {
        write(PAIR, null);
        void fresh();
      }
    }, 3000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [phase, loadConfig]);

  if (phase === 'loading') return <Shell><p className="text-lg text-muted-foreground">Đang mở loa…</p></Shell>;
  if (phase === 'pairing') return <PairScreen pair={pair} error={error} />;
  return <Player keyValue={key} config={config} error={error} onRevoked={forget} onConfig={() => void loadConfig(key)} />;
}

function Shell({ children, className }: { children: React.ReactNode; className?: string }) {
  return <main className={cn('flex min-h-dvh flex-col bg-background px-6 py-8 text-foreground sm:px-12', className)}>{children}</main>;
}

function PairScreen({ pair, error }: { pair: PendingPair | null; error: string }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = pair ? Math.max(0, Math.round((new Date(pair.expiresAt).getTime() - now) / 1000)) : 0;
  return (
    <Shell className="items-center justify-center text-center">
      <Megaphone className="size-10 text-primary" aria-hidden />
      <h1 className="mt-4 font-display text-3xl font-semibold">Ghép máy này làm loa thông báo</h1>
      <p className="mt-3 max-w-xl text-lg text-muted-foreground">Trên máy tính có PMS, vào Phát thông báo ra loa, mục Máy loa, bấm Thêm loa và nhập mã dưới đây.</p>
      <p aria-live="polite" className="mt-10 font-mono text-[clamp(3.5rem,14vw,9rem)] font-semibold leading-none tracking-[0.12em] text-primary">
        {pair ? `${pair.code.slice(0, 3)} ${pair.code.slice(3)}` : '··· ···'}
      </p>
      {pair && <p className="mt-6 text-muted-foreground">Mã đổi sau {Math.floor(left / 60)} phút {String(left % 60).padStart(2, '0')} giây</p>}
      {error && <p role="alert" className="mt-4 text-destructive">{error}</p>}
    </Shell>
  );
}

function Player({ keyValue, config, error, onRevoked, onConfig }: { keyValue: string; config: SpeakerConfig | null; error: string; onRevoked: () => void; onConfig: () => void }) {
  const voices = useVoices();
  const [prefs, setPrefs] = React.useState<Prefs>({ voiceURI: '', rate: 1, volume: 1, chime: true });
  const [started, setStarted] = React.useState(false);
  const [connected, setConnected] = React.useState(false);
  const [joinError, setJoinError] = React.useState('');
  const [current, setCurrent] = React.useState<Announce | null>(null);
  const [history, setHistory] = React.useState<Played[]>([]);
  const [now, setNow] = React.useState(() => new Date());

  React.useEffect(() => {
    const p = read<Prefs>(PREFS);
    if (p) setPrefs((x) => ({ ...x, ...p }));
  }, []);
  const savePrefs = (p: Prefs) => {
    setPrefs(p);
    write(PREFS, p);
  };

  const viVoices = voices.filter(isVi);
  const voice = voices.find((v) => v.voiceURI === prefs.voiceURI) ?? defaultVoice(voices);
  const voiceOk = !!voice && isVi(voice);

  // giá trị mới nhất cho vòng phát (chạy ngoài render)
  const live = React.useRef({ voice, prefs, started, key: keyValue });
  live.current = { voice, prefs, started, key: keyValue };
  const queue = React.useRef<Announce[]>([]);
  const busy = React.useRef(false);
  const seen = React.useRef<Set<string>>(new Set());
  const utter = React.useRef<SpeechSynthesisUtterance | null>(null);

  const speak = React.useCallback(async (text: string): Promise<boolean> => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const { voice: v, prefs: p } = live.current;
    for (const part of splitForSpeech(text)) {
      const ok = await new Promise<boolean>((resolve) => {
        const u = new SpeechSynthesisUtterance(part);
        u.lang = v?.lang ?? 'vi-VN';
        if (v) u.voice = v;
        u.rate = p.rate;
        u.volume = p.volume;
        const guard = setTimeout(() => {
          window.speechSynthesis.cancel();
          resolve(false);
        }, 15_000 + part.length * 200);
        u.onend = () => {
          clearTimeout(guard);
          resolve(true);
        };
        u.onerror = () => {
          clearTimeout(guard);
          resolve(false);
        };
        utter.current = u; // giữ tham chiếu: có trình duyệt dọn mất câu đang đọc thì không báo đọc xong
        window.speechSynthesis.speak(u);
      });
      if (!ok) return false;
    }
    return true;
  }, []);

  const pump = React.useCallback(async () => {
    if (busy.current || !live.current.started) return;
    busy.current = true;
    try {
      while (queue.current.length) {
        const a = queue.current.shift()!;
        setCurrent(a);
        const { prefs: p } = live.current;
        if (p.chime) (a.urgent ? playUrgent : playChime)(p.volume);
        await sleep(a.urgent ? 1700 : 900);
        let ok = true;
        const n = Math.min(Math.max(a.repeatCount, 1), 3);
        for (let i = 0; i < n; i++) {
          ok = (await speak(a.urgent && i === 0 ? `Thông báo khẩn. ${a.text}` : a.text)) && ok;
          if (i < n - 1) await sleep(1200);
        }
        setHistory((h) => [{ ...a, at: new Date().toISOString(), ok }, ...h].slice(0, 12));
        if (!a.test && ok) void speakerAck(live.current.key, a.id, true);
        await sleep(500);
      }
    } finally {
      busy.current = false;
      setCurrent(null);
    }
  }, [speak]);

  const enqueue = React.useCallback((a: Announce) => {
    if (!a?.id || seen.current.has(a.id)) return;
    seen.current.add(a.id);
    if (seen.current.size > 300) seen.current = new Set([...seen.current].slice(-150));
    if (!a.test) void speakerAck(live.current.key, a.id, false); // đã nhận (chưa đọc)
    queue.current.push(a);
    void pump();
  }, [pump]);

  const fetchPending = React.useCallback(async () => {
    const r = await speakerPending(live.current.key);
    if (r.status === 401) return onRevoked();
    for (const a of r.data ?? []) enqueue(a);
  }, [enqueue, onRevoked]);

  useRealtime({
    rooms: [],
    speakerKey: keyValue,
    enabled: !!keyValue,
    handlers: {
      announce: (a: Announce) => enqueue(a),
      'speaker.config': () => onConfig(),
      'speaker.revoked': () => onRevoked(),
    },
    onSpeakerJoin: (r) => {
      setJoinError(r.ok ? '' : r.error === 'LOCKDOWN' ? 'Hệ thống đang khoá khẩn cấp' : 'Máy loa chưa ghép hoặc đã bị thu hồi');
      if (r.ok) void fetchPending();
      else if (r.error === 'SPEAKER_KEY_INVALID') onRevoked();
    },
    onStatus: setConnected,
    onReconnect: () => void fetchPending(),
  });

  // báo còn sống mỗi phút và phát bù nếu kết nối realtime bị chặn
  React.useEffect(() => {
    if (!keyValue) return;
    const beat = async () => {
      const r = await speakerHeartbeat(keyValue, { voiceName: live.current.voice?.name ?? '', voiceOk: !!live.current.voice && isVi(live.current.voice), userAgent: navigator.userAgent.slice(0, 300) });
      if (r.status === 401) return onRevoked();
      void fetchPending();
    };
    void beat();
    const t = setInterval(beat, 60_000);
    return () => clearInterval(t);
  }, [keyValue, fetchPending, onRevoked]);

  React.useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  // giữ màn hình sáng khi đang phát
  React.useEffect(() => {
    if (!started) return;
    type Lock = { release(): Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<Lock> } };
    let lock: Lock | null = null;
    const req = async () => {
      try {
        lock = (await nav.wakeLock?.request('screen')) ?? null;
      } catch {
        /* máy không hỗ trợ */
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void req();
    };
    void req();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => undefined);
    };
  }, [started]);

  const start = () => {
    unlockAudio();
    if ('speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(' '));
    live.current.started = true;
    setStarted(true);
    void pump();
  };

  const test = () => {
    enqueue({ id: `local-${Date.now()}`, propertyId: config?.propertyId ?? '', department: 'ALL', departmentLabel: 'Thử', text: `Đây là loa ${config?.name ?? 'thông báo'}. Nghe rõ là loa đã sẵn sàng.`, urgent: false, repeatCount: 1, kind: 'MANUAL', autoType: null, sentAt: new Date().toISOString(), test: true });
  };

  const shown = current ?? history[0] ?? null;
  const online = connected && !joinError;
  return (
    <Shell className="gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">{config?.name ?? 'Loa thông báo'}</h1>
          <p className="mt-1 text-base text-muted-foreground">
            {config ? `${config.propertyName} · ${config.area === 'GUEST' ? 'Khu khách' : 'Khu nhân viên'} · ${config.departmentLabels.join(', ')}` : error || 'Đang kết nối…'}
          </p>
        </div>
        <div className="flex items-center gap-4 text-base">
          <span className={cn('inline-flex items-center gap-2', !online && 'text-destructive')}>
            {online ? <Wifi className="size-5" aria-hidden /> : <WifiOff className="size-5" aria-hidden />}
            {online ? 'Đang nhận' : joinError || 'Mất kết nối, đang nối lại'}
          </span>
          <span className="font-mono text-2xl tabular-nums">{fmtTime(now)}</span>
        </div>
      </header>

      <section aria-live="assertive" className={cn('flex flex-1 flex-col justify-center rounded-2xl', current?.urgent && 'bg-destructive px-8 py-10 text-destructive-foreground')}>
        {shown ? (
          <>
            <p className={cn('text-base', current?.urgent ? 'opacity-90' : 'text-muted-foreground')}>
              {shown.urgent ? 'Khẩn · ' : ''}{shown.departmentLabel} · {fmtTime(shown.sentAt)}{current ? ' · đang đọc' : ''}
            </p>
            <p className="mt-3 max-w-5xl text-balance font-display text-[clamp(2rem,5.5vw,4.5rem)] font-semibold leading-tight">{shown.text}</p>
          </>
        ) : (
          <p className="text-2xl text-muted-foreground">Chưa có thông báo nào. Có thông báo mới, loa sẽ kêu chuông rồi đọc.</p>
        )}
      </section>

      {!started && (
        <button type="button" onClick={start} className="flex items-center justify-center gap-3 rounded-xl bg-primary px-8 py-6 text-2xl font-semibold text-primary-foreground shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40">
          <Volume2 className="size-7" aria-hidden /> Bấm để bắt đầu phát
        </button>
      )}

      {!voiceOk && (
        <div role="alert" className="rounded-xl border border-warning/50 bg-warning/10 p-4 text-base text-foreground">
          <p className="font-semibold">Máy này chưa có giọng đọc tiếng Việt cài sẵn: loa chỉ kêu chuông và hiện chữ.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Windows: Cài đặt, Thời gian và ngôn ngữ, Giọng nói, Thêm giọng nói, chọn Tiếng Việt (giọng An). Mở lại trình duyệt.</li>
            <li>Android, TV box: cài Dịch vụ chuyển văn bản thành giọng nói của Google, tải gói Tiếng Việt, đặt làm mặc định.</li>
            <li>iPhone, iPad, Mac: Cài đặt, Trợ năng, Nội dung được đọc, Giọng nói, tải giọng Linh (Tiếng Việt).</li>
          </ul>
          {viVoices.some(isOnline) && <p className="mt-2 text-sm">Có giọng tiếng Việt trực tuyến (Online) nhưng chữ thông báo sẽ được gửi lên máy chủ của hãng để đọc; chỉ chọn trong cài đặt bên dưới nếu chấp nhận điều đó.</p>}
        </div>
      )}

      <footer className="grid gap-6 lg:grid-cols-[1fr_auto]">
        <div>
          <h2 className="text-lg font-semibold">Đã phát gần đây</h2>
          {history.length === 0 ? <p className="mt-1 text-muted-foreground">Chưa có.</p> : (
            <ul className="mt-2 space-y-1 text-base">
              {history.map((h) => (
                <li key={`${h.id}-${h.at}`} className="flex gap-3">
                  <span className="w-14 shrink-0 font-mono tabular-nums text-muted-foreground">{fmtTime(h.at)}</span>
                  <span className={cn('min-w-0', h.urgent && 'font-semibold')}>{h.text}{!h.ok && <span className="text-muted-foreground"> (chưa đọc được)</span>}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <details className="rounded-xl border bg-card p-4 text-base text-card-foreground lg:w-96">
          <summary className="cursor-pointer font-semibold">Giọng đọc, tốc độ, âm lượng</summary>
          <div className="mt-3 space-y-3">
            <label className="block">Giọng đọc
              <select className="mt-1 h-11 w-full rounded-md border border-input bg-secondary px-2" value={voice?.voiceURI ?? ''} onChange={(e) => savePrefs({ ...prefs, voiceURI: e.target.value })}>
                {!voice && <option value="">Không có giọng tiếng Việt</option>}
                {viVoices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}{isOnline(v) ? ' (trực tuyến, gửi chữ ra ngoài)' : ''}</option>)}
                {voices.filter((v) => !isVi(v)).length > 0 && <optgroup label="Giọng khác (không phải tiếng Việt)">{voices.filter((v) => !isVi(v)).map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</optgroup>}
              </select>
            </label>
            <label className="block">Tốc độ đọc: {prefs.rate.toFixed(1)}
              <input type="range" min={0.6} max={1.4} step={0.1} value={prefs.rate} onChange={(e) => savePrefs({ ...prefs, rate: Number(e.target.value) })} className="mt-1 w-full accent-[hsl(var(--primary))]" />
            </label>
            <label className="block">Âm lượng: {Math.round(prefs.volume * 100)}%
              <input type="range" min={0.2} max={1} step={0.1} value={prefs.volume} onChange={(e) => savePrefs({ ...prefs, volume: Number(e.target.value) })} className="mt-1 w-full accent-[hsl(var(--primary))]" />
            </label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={prefs.chime} onChange={(e) => savePrefs({ ...prefs, chime: e.target.checked })} /> Kêu chuông trước khi đọc</label>
            <button type="button" onClick={test} disabled={!started} className="h-11 w-full rounded-md border border-input font-medium disabled:opacity-50">Nghe thử</button>
            <p className="text-sm text-muted-foreground">Cài đặt lưu riêng trên máy này. Muốn bỏ máy, quản lý bấm Thu hồi trong PMS: máy tự quay về màn hình ghép mã.</p>
          </div>
        </details>
      </footer>
    </Shell>
  );
}
