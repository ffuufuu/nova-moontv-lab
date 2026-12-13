// 画质处理链（WebGL2，单 pass）
//
// 一条链里按顺序做完四件事：
//   1. 去块：双边平滑，压低低码率的 8×8 压缩块
//   2. 亮度锐化：只对 luma 做 unsharp，色度不动 → 不出彩边
//   3. 双尺度局部对比：3×3 抓边缘 + 宽半径抓结构
//   4. 风格调色：对比度 / 饱和度 / 色温，替代原来的 CSS filter
//
// 仍然不做分辨率放大：信息丢了的片子不会变清晰，这里只做「看起来更实」。

export interface QualityPreset {
  /** 亮度锐化强度，0 ~ 1 */
  strength: number;
  /** 去块混合，0 ~ 1 */
  deblock: number;
  /** 结构对比强度，0 ~ 1 */
  clarity: number;
  /** 降噪强度，0 ~ 1。压颗粒和彩噪，在锐化之前做 */
  denoise: number;
}

export interface StylePreset {
  /** 对比度，1 为原样 */
  contrast: number;
  /** 饱和度，1 为原样 */
  saturation: number;
  /** 色温，0 ~ 1，正数偏暖 */
  warm: number;
  /** 提暗部，0 ~ 1。>0 时低亮度会被拉起来，用于死黑片源 */
  lift: number;
  /** 压高光，0 ~ 1。>0 时高光走软肩，避免雪面/夜景灯一片死白 */
  highlight: number;
  /** 整体亮度倍率，1 为原样。手动微调用，0.7 ~ 1.3 */
  brightness?: number;
}

export interface CASRendererOptions {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  quality: QualityPreset;
  style: StylePreset;
  /** 单帧处理耗时预算（毫秒），持续超出则触发 onPerfDrop */
  budgetMs?: number;
  /** 性能不足时的回调，调用方应据此自动降档 */
  onPerfDrop?: () => void;
  /** 渲染失败（多为跨域读帧受限）时的回调 */
  onError?: (err: unknown) => void;
  /** WebGL 上下文被系统回收后恢复的回调，调用方应重建整条链 */
  onContextLost?: () => void;
}

export interface CASRendererController {
  stop: () => void;
  setQuality: (preset: QualityPreset) => void;
  setStyle: (preset: StylePreset) => void;
  getAverageCost: () => number;
  /** 上一次成功上传并绘制的时刻（performance.now），用于判断画面是否停更 */
  getLastDrawAt: () => number;
  /** WebGL 上下文是否已被系统回收（此时画面是死的，必须重建） */
  isContextLost: () => boolean;
}

const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  // 纹理坐标原点在左下，画面需要上下翻转
  vUV = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uStrength;
uniform float uClarity;
uniform float uDeblock;
uniform float uDenoise;
uniform float uContrast;
uniform float uSaturation;
uniform float uWarm;
uniform float uLift;
uniform float uHighlight;
uniform float uBrightness;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 tap(float dx, float dy) {
  return texture(uTex, vUV + vec2(dx, dy) * uTexel).rgb;
}

float lumaOf(vec3 c) {
  return dot(c, LUMA);
}

// 降噪：同样是双边，但核更宽，专压颗粒噪点和彩噪
vec3 denoisePass(vec3 center) {
  if (uDenoise <= 0.001) return center;

  vec3 sum = center;
  float wsum = 1.0;
  vec3 neighbors[8] = vec3[8](
    tap(-1.0, -1.0), tap(0.0, -1.0), tap(1.0, -1.0), tap(-1.0, 0.0),
    tap(1.0, 0.0), tap(-1.0, 1.0), tap(0.0, 1.0), tap(1.0, 1.0)
  );

  for (int i = 0; i < 8; i++) {
    float d = distance(neighbors[i], center);
    float w = exp(-d * d * 200.0);
    sum += neighbors[i] * w;
    wsum += w;
  }
  return mix(center, sum / wsum, uDenoise);
}

// 双边平滑：只平均颜色相近的邻居，块的边界被抹掉，真实边缘保留
vec3 deblockPass(vec3 center) {
  if (uDeblock <= 0.001) return center;

  vec3 sum = center;
  float wsum = 1.0;
  vec3 neighbors[8] = vec3[8](
    tap(-1.0, -1.0), tap(0.0, -1.0), tap(1.0, -1.0), tap(-1.0, 0.0),
    tap(1.0, 0.0), tap(-1.0, 1.0), tap(0.0, 1.0), tap(1.0, 1.0)
  );

  for (int i = 0; i < 8; i++) {
    float d = distance(neighbors[i], center);
    float w = exp(-d * d * 60.0);
    sum += neighbors[i] * w;
    wsum += w;
  }
  return mix(center, sum / wsum, uDeblock);
}

// 影调曲线：先提暗部（gamma 式抬升，端点不动），再给高光加软肩
vec3 toneCurve(vec3 c) {
  if (uLift > 0.001) {
    c = pow(max(c, 0.0), vec3(1.0 - uLift * 0.38));
  }
  if (uHighlight > 0.001) {
    float l = lumaOf(c);
    float shoulder = smoothstep(0.62, 1.0, l) * uHighlight * 0.4;
    c *= (1.0 - shoulder);
  }
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec3 c = denoisePass(deblockPass(texture(uTex, vUV).rgb));

  // 只在亮度上锐化，色度完全不动，避免边缘出彩色光晕
  float lc = lumaOf(c);
  float b3 = (lc * 4.0
    + lumaOf(tap(0.0, -1.0)) + lumaOf(tap(0.0, 1.0))
    + lumaOf(tap(-1.0, 0.0)) + lumaOf(tap(1.0, 0.0))) / 8.0;

  float bWide = (
    lumaOf(tap(-2.0, -2.0)) + lumaOf(tap(2.0, -2.0)) +
    lumaOf(tap(-2.0, 2.0)) + lumaOf(tap(2.0, 2.0)) +
    2.0 * (lumaOf(tap(-2.0, 0.0)) + lumaOf(tap(2.0, 0.0)) +
           lumaOf(tap(0.0, -2.0)) + lumaOf(tap(0.0, 2.0))) +
    4.0 * lc) / 16.0;

  float detail = lc - b3;        // 高频：边缘
  float structure = b3 - bWide;  // 中频：结构

  float delta = uStrength * detail + uClarity * structure;
  // 限幅，压住过冲造成的白边黑边
  delta = clamp(delta, -0.10, 0.10);

  vec3 rgb = c + delta;

  // 影调（提暗部 / 压高光），先于调色，避免调色把曲线压回去
  rgb = toneCurve(rgb);

  // 手动亮度：乘在影调之后、调色之前，避免暗部被对比度再压死
  rgb *= uBrightness;

  // 风格调色
  rgb = (rgb - 0.5) * uContrast + 0.5;
  float l2 = lumaOf(rgb);
  rgb = mix(vec3(l2), rgb, uSaturation);
  rgb.r += uWarm * 0.035;
  rgb.g += uWarm * 0.008;
  rgb.b -= uWarm * 0.030;

  outColor = vec4(clamp(rgb, 0.0, 1.0), 1.0);
}`;

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('创建着色器失败');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('着色器编译失败: ' + (log || '未知原因'));
  }
  return shader;
}

export function createCASRenderer(
  options: CASRendererOptions
): CASRendererController {
  const { video, canvas } = options;
  const budgetMs = options.budgetMs ?? 13;

  let quality = options.quality;
  let style = options.style;

  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    desynchronized: true,
  });
  if (!gl) {
    throw new Error('浏览器不支持 WebGL2');
  }

  const program = gl.createProgram();
  if (!program) throw new Error('创建着色器程序失败');
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    throw new Error('着色器链接失败: ' + (log || '未知原因'));
  }
  gl.useProgram(program);

  // 覆盖整个画布的两个三角形
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW
  );
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uTex = gl.getUniformLocation(program, 'uTex');
  const uTexel = gl.getUniformLocation(program, 'uTexel');
  const uStrength = gl.getUniformLocation(program, 'uStrength');
  const uClarity = gl.getUniformLocation(program, 'uClarity');
  const uDeblock = gl.getUniformLocation(program, 'uDeblock');
  const uDenoise = gl.getUniformLocation(program, 'uDenoise');
  const uContrast = gl.getUniformLocation(program, 'uContrast');
  const uSaturation = gl.getUniformLocation(program, 'uSaturation');
  const uWarm = gl.getUniformLocation(program, 'uWarm');
  const uLift = gl.getUniformLocation(program, 'uLift');
  const uHighlight = gl.getUniformLocation(program, 'uHighlight');
  const uBrightness = gl.getUniformLocation(program, 'uBrightness');

  gl.uniform1i(uTex, 0);
  gl.uniform1f(uStrength, quality.strength);
  gl.uniform1f(uClarity, quality.clarity);
  gl.uniform1f(uDeblock, quality.deblock);
  gl.uniform1f(uDenoise, quality.denoise);
  gl.uniform1f(uContrast, style.contrast);
  gl.uniform1f(uSaturation, style.saturation);
  gl.uniform1f(uWarm, style.warm);
  gl.uniform1f(uLift, style.lift);
  gl.uniform1f(uHighlight, style.highlight);
  gl.uniform1f(uBrightness, style.brightness ?? 1);

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  let textureWidth = 0;
  let textureHeight = 0;

  let stopped = false;
  let halted = false;
  let perfDropFired = false;
  let avgCost = 0;
  let sampleCount = 0;
  let lastDrawAt = 0;
  // 手机切后台时系统常直接回收 WebGL 上下文。丢失后所有绘制调用都变成静默无效，
  // 不抛异常，结果是画布永远停在最后一帧——只能重建整条链才能恢复。
  let contextLost = false;

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
  };

  const handleContextRestored = () => {
    contextLost = false;
    options.onContextLost?.();
  };

  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  const uploadTexture = (): boolean => {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return false;

    if (width !== textureWidth || height !== textureHeight) {
      textureWidth = width;
      textureHeight = height;
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(uTexel, 1 / width, 1 / height);
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    // 直接从 video 上传；跨域未放行时会抛 SecurityError，由调用方兜底
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    return true;
  };

  const drawFrame = (): void => {
    if (stopped || halted) return;
    if (contextLost || gl.isContextLost()) {
      contextLost = true;
      return;
    }
    if (video.readyState < 2 || video.ended) return;

    const start = performance.now();
    try {
      if (!uploadTexture()) return;
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } catch (err) {
      // 跨域受限的源无法读帧，直接停掉并通知调用方恢复原始 video
      halted = true;
      options.onError?.(err);
      return;
    }

    // 上传是同步的，这里量到的耗时能反映真实开销
    if (!gl.isContextLost()) lastDrawAt = performance.now();
    else contextLost = true;
    const cost = performance.now() - start;
    sampleCount += 1;
    avgCost = sampleCount === 1 ? cost : avgCost * 0.9 + cost * 0.1;

    if (!perfDropFired && sampleCount > 90 && avgCost > budgetMs) {
      perfDropFired = true;
      options.onPerfDrop?.();
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const withRVFC = video as any;
  const useRVFC = typeof withRVFC.requestVideoFrameCallback === 'function';

  let frameHandle = 0;
  let rafHandle = 0;

  if (useRVFC) {
    const onVideoFrame = () => {
      if (stopped || halted) return;
      drawFrame();
      if (stopped || halted) return;
      frameHandle = withRVFC.requestVideoFrameCallback(onVideoFrame);
    };
    frameHandle = withRVFC.requestVideoFrameCallback(onVideoFrame);
  } else {
    const onAnimationFrame = () => {
      if (stopped || halted) return;
      drawFrame();
      if (stopped || halted) return;
      rafHandle = requestAnimationFrame(onAnimationFrame);
    };
    rafHandle = requestAnimationFrame(onAnimationFrame);
  }

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      if (frameHandle && typeof withRVFC.cancelVideoFrameCallback === 'function') {
        withRVFC.cancelVideoFrameCallback(frameHandle);
      }
      if (rafHandle) cancelAnimationFrame(rafHandle);
      try {
        gl.deleteTexture(texture);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        const lose = gl.getExtension('WEBGL_lose_context');
        lose?.loseContext();
      } catch {
        /* 忽略释放异常 */
      }
    },
    setQuality: (preset: QualityPreset) => {
      quality = preset;
      gl.useProgram(program);
      gl.uniform1f(uStrength, preset.strength);
      gl.uniform1f(uClarity, preset.clarity);
      gl.uniform1f(uDeblock, preset.deblock);
      gl.uniform1f(uDenoise, preset.denoise);
    },
    setStyle: (preset: StylePreset) => {
      style = preset;
      gl.useProgram(program);
      gl.uniform1f(uContrast, preset.contrast);
      gl.uniform1f(uSaturation, preset.saturation);
      gl.uniform1f(uWarm, preset.warm);
      gl.uniform1f(uLift, preset.lift);
      gl.uniform1f(uHighlight, preset.highlight);
      gl.uniform1f(uBrightness, preset.brightness ?? 1);
    },
    getAverageCost: () => avgCost,
    getLastDrawAt: () => lastDrawAt,
    isContextLost: () => contextLost || gl.isContextLost(),
  };
}