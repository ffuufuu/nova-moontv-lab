// 声音增强：人声提亮 + 音量增益
//
// 用 Web Audio 在客户端处理 <video> 的音频，不依赖任何服务端能力。
// 链路：source → 高通(去闷声) → 中频 peaking(提人声) → 压缩器(抬平均音量) → gain → 输出
//
// 注意：createMediaElementSource 只能对同一个 video 调一次，所以按元素缓存。

export interface AudioEnhanceOptions {
  /** 提人声：中频 +6dB，同时打开压缩器 */
  voice: boolean;
  /** 音量增益，单位 dB，0 表示不增益 */
  gainDb: number;
  /** 音频延后毫秒数，0 ~ 2000。音频比画面快时用得上 */
  delayMs?: number;
}

export interface AudioEnhancer {
  /** 应用参数；首次调用会自动建图并 resume，需要在用户手势里调用 */
  apply: (options: AudioEnhanceOptions) => Promise<boolean>;
  /** 当前是否已建图 */
  isReady: () => boolean;
  /** 主动检查并恢复被系统打断的音频上下文（页面可见时才动） */
  nudge: () => void;
  dispose: () => void;
}

const MAX_GAIN = 4.0; // 约 +12dB，后面挂了限幅器防破音

const cache = new WeakMap<HTMLVideoElement, AudioEnhancer>();

export function getAudioEnhancer(video: HTMLVideoElement): AudioEnhancer {
  const existing = cache.get(video);
  if (existing) return existing;

  let ctx: AudioContext | null = null;
  let source: MediaElementAudioSourceNode | null = null;
  let highpass: BiquadFilterNode | null = null;
  let presence: BiquadFilterNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let delayNode: DelayNode | null = null;
  let gainNode: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;
  let resumeIfNeeded = () => undefined as void;

  const ensureGraph = (): boolean => {
    if (ctx) return true;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return false;

    try {
      ctx = new Ctor();
      source = ctx.createMediaElementSource(video);
      highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 20;
      highpass.Q.value = 0.7;

      presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2600;
      presence.Q.value = 1.1;
      presence.gain.value = 0;

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -22;
      compressor.knee.value = 18;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.25;

      delayNode = ctx.createDelay(2.5);
      delayNode.delayTime.value = 0;

      gainNode = ctx.createGain();
      gainNode.gain.value = 1;

      // 末尾限幅：增益拉到 +12dB 时兜住爆音
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;

      source.connect(highpass);
      highpass.connect(presence);
      presence.connect(delayNode);
      delayNode.connect(compressor);
      compressor.connect(gainNode);
      gainNode.connect(limiter);
      limiter.connect(ctx.destination);

      // 被系统打断后必须无条件恢复：切后台时上下文会被 suspend，
      // 而 video 往往同时被连带卡住（paused=true），此时若还要求「正在播」才 resume，
      // 就会永远停在死锁状态——表现是画面/声音一起卡死，只有重新点一次增益才好。
      resumeIfNeeded = () => {
        if (!ctx) return;
        if ((ctx.state as string) === 'running') return;
        if (typeof document !== 'undefined' && document.hidden) return;
        void ctx.resume().catch(() => undefined);
      };
      ctx.addEventListener?.('statechange', resumeIfNeeded);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) return;
          resumeIfNeeded();
          window.setTimeout(resumeIfNeeded, 300);
        });
      }
      return true;
    } catch (err) {
      console.warn('声音增强初始化失败:', err);
      ctx = null;
      return false;
    }
  };

  const enhancer: AudioEnhancer = {
    apply: async ({ voice, gainDb, delayMs = 0 }) => {
      if (!ensureGraph() || !ctx) return false;
      if (!highpass || !presence || !compressor || !gainNode || !delayNode)
        return false;

      if ((ctx.state as string) !== 'running') {
        try {
          await ctx.resume();
        } catch {
          /* 交给调用方提示 */
        }
      }

      const gainValue = Math.min(
        MAX_GAIN,
        Math.max(0.5, Math.pow(10, gainDb / 20))
      );
      gainNode.gain.value = gainValue;
      delayNode.delayTime.value =
        Math.min(2000, Math.max(0, delayMs)) / 1000;

      if (voice) {
        highpass.frequency.value = 90;
        presence.gain.value = 6;
        compressor.threshold.value = -26;
        compressor.ratio.value = 3.5;
      } else {
        highpass.frequency.value = 20;
        presence.gain.value = 0;
        compressor.threshold.value = -10;
        compressor.ratio.value = 1;
      }

      return ctx.state === 'running';
    },
    isReady: () => !!ctx,
    nudge: () => resumeIfNeeded(),
    dispose: () => {
      try {
        source?.disconnect();
        highpass?.disconnect();
        presence?.disconnect();
        compressor?.disconnect();
        delayNode?.disconnect();
        gainNode?.disconnect();
        limiter?.disconnect();
        void ctx?.close();
      } catch {
        /* ignore */
      }
      ctx = null;
      source = null;
      highpass = null;
      presence = null;
      compressor = null;
      delayNode = null;
      gainNode = null;
      limiter = null;
    },
  };

  cache.set(video, enhancer);
  return enhancer;
}