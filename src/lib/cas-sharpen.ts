// 轻量锐化渲染器（WebGL2）
//
// 目的：替代 WebGPU 版 Anime4K 在移动端的定位。
// - 只用一次 fragment pass，不做分辨率放大，输出尺寸 = 视频原生尺寸
// - 换来的只是「边缘更实」的观感，不会让糊片变清晰（信息本来就没了）
// - 代价远小于超分：1080p 在手机 GPU 上是毫秒级

export interface CASRendererOptions {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  /** 锐化强度，0 ~ 1。0.35 左右是自然档 */
  strength?: number;
  /** 去块强度，0 ~ 1。0 表示关闭；0.35 左右能明显压掉低码率块效应 */
  deblock?: number;
  /** 单帧处理耗时预算（毫秒），持续超出则触发 onPerfDrop */
  budgetMs?: number;
  /** 性能不足时的回调，调用方应据此自动关闭 */
  onPerfDrop?: () => void;
  /** 渲染失败（多为跨域读帧受限）时的回调 */
  onError?: (err: unknown) => void;
}

export interface CASRendererController {
  stop: () => void;
  setStrength: (value: number) => void;
  setDeblock: (value: number) => void;
  getAverageCost: () => number;
}

const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  // 纹理坐标原点在左下，画面需要上下翻转
  vUV = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// 对比度自适应锐化：平坦区域几乎不动，细节区域才加压，末尾夹回邻域范围防止白边
// uDeblock > 0 时先做一遍双边平滑，把 8×8 压缩块的边界抹掉（只平滑颜色相近的像素，边缘保留）
const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uStrength;
uniform float uDeblock;
out vec4 outColor;

vec3 deblockPass(vec3 center) {
  if (uDeblock <= 0.001) return center;

  vec2 t = uTexel;
  vec3 s0 = texture(uTex, vUV + vec2(-t.x, -t.y)).rgb;
  vec3 s1 = texture(uTex, vUV + vec2(0.0, -t.y)).rgb;
  vec3 s2 = texture(uTex, vUV + vec2(t.x, -t.y)).rgb;
  vec3 s3 = texture(uTex, vUV + vec2(-t.x, 0.0)).rgb;
  vec3 s4 = texture(uTex, vUV + vec2(t.x, 0.0)).rgb;
  vec3 s5 = texture(uTex, vUV + vec2(-t.x, t.y)).rgb;
  vec3 s6 = texture(uTex, vUV + vec2(0.0, t.y)).rgb;
  vec3 s7 = texture(uTex, vUV + vec2(t.x, t.y)).rgb;

  vec3 sum = center;
  float wsum = 1.0;
  vec3 neighbors[8] = vec3[8](s0, s1, s2, s3, s4, s5, s6, s7);
  for (int i = 0; i < 8; i++) {
    float d = distance(neighbors[i], center);
    float w = exp(-d * d * 60.0);
    sum += neighbors[i] * w;
    wsum += w;
  }
  return mix(center, sum / wsum, uDeblock);
}

void main() {
  vec3 raw = texture(uTex, vUV).rgb;
  vec3 c = deblockPass(raw);

  vec3 n = texture(uTex, vUV + vec2(0.0, -uTexel.y)).rgb;
  vec3 s = texture(uTex, vUV + vec2(0.0, uTexel.y)).rgb;
  vec3 w = texture(uTex, vUV + vec2(-uTexel.x, 0.0)).rgb;
  vec3 e = texture(uTex, vUV + vec2(uTexel.x, 0.0)).rgb;

  vec3 blur = (n + s + w + e) * 0.25;
  vec3 mn = min(min(n, s), min(w, e));
  vec3 mx = max(max(n, s), max(w, e));

  // amp 接近 1 表示这里是有细节的中等亮度区域，接近 0 表示平坦或过曝/死黑
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));

  vec3 sharpened = c + (c - blur) * (uStrength * amp * 2.0);

  // 夹回局部极值附近，避免振铃与白边
  sharpened = clamp(sharpened, min(mn, c) - 0.02, max(mx, c) + 0.02);

  outColor = vec4(clamp(sharpened, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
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

export function createCASRenderer(options: CASRendererOptions): CASRendererController {
  const { video, canvas } = options;
  const budgetMs = options.budgetMs ?? 13;
  let strength = options.strength ?? 0.35;
  let deblock = options.deblock ?? 0;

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
  const uDeblock = gl.getUniformLocation(program, 'uDeblock');
  gl.uniform1i(uTex, 0);
  gl.uniform1f(uStrength, strength);
  gl.uniform1f(uDeblock, deblock);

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
    setStrength: (value: number) => {
      strength = value;
      gl.useProgram(program);
      gl.uniform1f(uStrength, strength);
    },
    setDeblock: (value: number) => {
      deblock = value;
      gl.useProgram(program);
      gl.uniform1f(uDeblock, deblock);
    },
    getAverageCost: () => avgCost,
  };
}