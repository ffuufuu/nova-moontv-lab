// 声音增强：人声提亮 + 音量增益
//
// 用 Web Audio 在客户端处理 <video> 的音频，不依赖任何服务端能力。
// 链路：source → 高通(去闷声) → 中频 peaking(提人声) → 延时 → 压缩 → gain → 限幅 → 输出
//
// ⚠️ 关键约束：createMediaElementSource 只能对同一个 video 调一次，而且一旦调用，
// 这个元素的音频就永久交给 Web Audio（没有任何 API 能还回原生输出）。
// 如果此时 AudioContext 处于 suspended，结果就是「没声音 + 视频解码被拖停 + 画面全黑」，
// 只有刷新页面才能恢复。所以必须**先确认上下文真的在 running，才允许接管音频**。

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
  let creating: Promise<boolean> | null = null;
  let resumeIfNeeded = () => undefined as void;

  // 建图：先把上下文跑到 running，确认成功后才接管 video 的音频
  const ensureGraph = async (): Promise<boolean> => {
    if (ctx) return true;
    if (creating) return creating;

    creating = (async () => {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return false;

      let next: AudioContext | null = null;
      try {
        next = new Ctor();
        if ((next.state as string) !== 'running') {
          try {
            await next.resume();
          } catch {
            /* 下面统一判定 */
          }
        }
        // 没跑到 running 就彻底放弃：宁可这次不增强，也不能把音频接管到死上下文里
        if ((next.state as string) !== 'running') {
          try {
            void next.close();
          } catch {
            /* ignore */
          }
          return false;
        }

        ctx = next;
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
        try {
          source?.disconnect();
        } catch {
          /* ignore */
        }
        try {
          void next?.close();
        } catch {
          /* ignore */
        }
        ctx = null;
        source = null;
        return false;
      }
    })();

    const ok = await creating;
    if (!ok) creating = null;
    return ok;
  };

  const enhancer: AudioEnhancer = {
    apply: async ({ voice, gainDb, delayMs = 0 }) => {
      if (!(await ensureGraph()) || !ctx) return false;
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

      return (ctx.state as string) === 'running';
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
      creating = null;
    },
  };

  cache.set(video, enhancer);
  return enhancer;
}