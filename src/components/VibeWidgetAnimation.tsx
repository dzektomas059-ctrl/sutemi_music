import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { extractDominantColorsFromImage, hexToRgb, type RgbTuple } from '../utils/coverColor';

interface VibeWidgetAnimationProps {
  coverUrl?: string;
  colors: [string, string, string];
  intensity?: number;
  className?: string;
}

const VERTEX_SHADER_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;
  varying vec2 v_uv;

  uniform vec2 u_res;
  uniform vec2 u_center;
  uniform float u_time;
  uniform float u_bass;
  uniform float u_mid;
  uniform float u_intensity;
  uniform vec3 u_c1;
  uniform vec3 u_c2;
  uniform vec3 u_c3;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.84, 0.54, -0.54, 0.84);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 1.85 + vec2(1.4, 7.8);
      a *= 0.48;
    }
    return v;
  }

  float ribbonArc(float field, float level, float width) {
    float d = abs(field - level);
    return exp(-pow(d / max(0.004, width), 2.0));
  }

  void main() {
    float aspect = u_res.x / max(1.0, u_res.y);
    // Position sphere behind "Моя волна" hero and capsule without cutting on column borders
    vec2 rel = v_uv - u_center;
    vec2 p = vec2(rel.x * aspect, rel.y);

    float t = u_time * (0.22 + u_mid * 0.12);
    float r = length(p);
    float angle = atan(p.y, p.x);

    // Smooth, silky low-frequency domain warp
    vec2 q = vec2(
      fbm(p * 1.25 + vec2(t * 0.36, -t * 0.24)),
      fbm(p * 1.25 + vec2(-t * 0.28, t * 0.38) + 3.7)
    );
    float f = fbm(p * 1.15 + 0.72 * q + vec2(t * 0.16, -t * 0.14));

    float breathe = 0.27 + 0.024 * sin(u_time * 0.75) + u_bass * 0.055;
    float angleWeight = smoothstep(0.02, 0.24, r);
    float waveWarp = (0.055 * sin(angle * 2.0 - t * 0.9) + 0.038 * cos(angle * 3.0 + t * 0.65)) * angleWeight;
    float distortedR = r - (f - 0.5) * (0.095 + u_bass * 0.045) - waveWarp * 0.45;

    // Volumetric radial core + soft outer corona
    float core = smoothstep(breathe + 0.19, breathe - 0.14, distortedR);
    float halo = exp(-distortedR * (3.1 - u_bass * 0.4));

    // Large, silky luminous ribbon arcs like Yandex Music
    float sphereMask = smoothstep(0.54, 0.08, distortedR);
    float ribbonField1 = f * 0.75 + 0.26 * sin(angle * 2.0 - t * 0.85 + r * 3.1) * angleWeight;
    float ribbonField2 = q.x * 0.65 + q.y * 0.35 + 0.22 * cos(angle * 3.0 + t * 0.7 - r * 2.5) * angleWeight;

    float arc1 = ribbonArc(ribbonField1, 0.52, 0.055) * sphereMask;
    float arc2 = ribbonArc(ribbonField1, 0.74, 0.045) * sphereMask;
    float arc3 = ribbonArc(ribbonField2, 0.58, 0.050) * sphereMask;
    float outerSweep = ribbonArc(
      distortedR - breathe * (0.76 + 0.11 * sin(angle * 2.0 + t * 0.8) * angleWeight),
      0.0,
      0.048
    ) * smoothstep(0.60, 0.12, r);

    // Subtle soft silk sheen without center pinwheel
    float rays = 0.5 + 0.5 * sin(angle * 3.0 + f * 3.2 - t * 0.9);
    float streakMask = smoothstep(0.56, 0.12, r) * angleWeight * rays * 0.12;

    // Smooth Fresnel rim
    float rim = exp(-pow((distortedR - breathe * 0.88) * 6.5, 2.0)) * (0.30 + u_mid * 0.30);

    // Rich silky color blend
    vec3 col = mix(u_c3 * 0.64, u_c2 * 0.88, smoothstep(0.24, 0.76, q.x));
    col = mix(col, u_c1 * 0.94, smoothstep(0.32, 0.84, f));
    col += u_c1 * rim * 0.36;
    col += mix(u_c2, u_c1, 0.55) * streakMask;

    vec3 ribbonTintA = mix(u_c1, vec3(1.0, 0.96, 0.84), 0.34);
    vec3 ribbonTintB = mix(u_c2, vec3(0.95, 0.92, 1.0), 0.28);
    col += ribbonTintA * (arc1 * 0.48 + outerSweep * (0.40 + u_bass * 0.26));
    col += ribbonTintB * (arc2 * 0.38 + arc3 * 0.34);

    // Gentle contrast vignette behind the lower control row & AI caption
    float controlContrast = mix(0.66, 1.0, smoothstep(-0.28, 0.16, rel.y));

    // Smooth radial fade + strict 4-edge attenuation so orb always dissolves into #000000
    float edgeFade = smoothstep(0.64, 0.11, r);
    edgeFade *= smoothstep(0.0, 0.22, v_uv.x) * smoothstep(1.0, 0.88, v_uv.x);
    edgeFade *= smoothstep(0.0, 0.14, v_uv.y) * smoothstep(1.0, 0.86, v_uv.y);

    float ribbonBoost = (arc1 + arc2 + arc3 + outerSweep) * 0.22;
    float energy = clamp((core * 0.48 + halo * 0.30 + rim * 0.20 + ribbonBoost) * edgeFade * u_intensity * controlContrast, 0.0, 0.86);

    vec3 finalCol = col * energy;
    finalCol = finalCol / (1.0 + finalCol * 0.42);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function VibeWidgetAnimation({
  coverUrl,
  colors,
  intensity = 0.85,
  className = '',
}: VibeWidgetAnimationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetColorsRef = useRef<[RgbTuple, RgbTuple, RgbTuple]>([
    hexToRgb(colors[0]),
    hexToRgb(colors[1]),
    hexToRgb(colors[2]),
  ]);
  const intensityRef = useRef(intensity);
  intensityRef.current = intensity;

  // Update target colors when coverUrl or fallback palette changes
  useEffect(() => {
    let cancelled = false;
    targetColorsRef.current = [
      hexToRgb(colors[0]),
      hexToRgb(colors[1]),
      hexToRgb(colors[2]),
    ];

    extractDominantColorsFromImage(coverUrl, colors).then((extracted) => {
      if (!cancelled) {
        targetColorsRef.current = extracted;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [coverUrl, colors[0], colors[1], colors[2]]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let disposed = false;

    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });

    const currentC1: RgbTuple = [...targetColorsRef.current[0]];
    const currentC2: RgbTuple = [...targetColorsRef.current[1]];
    const currentC3: RgbTuple = [...targetColorsRef.current[2]];

    let smoothBass = 0.1;
    let smoothMid = 0.08;
    let simTime = 0;
    let lastNow = performance.now();

    const getCenterCoords = (): [number, number] => {
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
      // On desktop full-width canvas, align sphere center behind right hero column (~66% X)
      return isDesktop ? [0.66, 0.54] : [0.5, 0.54];
    };

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      const program = vs && fs ? gl.createProgram() : null;

      if (program && vs && fs) {
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);

        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.useProgram(program);

          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            gl.STATIC_DRAW
          );

          const posLoc = gl.getAttribLocation(program, 'a_pos');
          gl.enableVertexAttribArray(posLoc);
          gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

          const uRes = gl.getUniformLocation(program, 'u_res');
          const uCenter = gl.getUniformLocation(program, 'u_center');
          const uTime = gl.getUniformLocation(program, 'u_time');
          const uBass = gl.getUniformLocation(program, 'u_bass');
          const uMid = gl.getUniformLocation(program, 'u_mid');
          const uIntensity = gl.getUniformLocation(program, 'u_intensity');
          const uC1 = gl.getUniformLocation(program, 'u_c1');
          const uC2 = gl.getUniformLocation(program, 'u_c2');
          const uC3 = gl.getUniformLocation(program, 'u_c3');

          const resize = () => {
            const parent = canvas.parentElement;
            if (!parent) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
            const w = Math.max(1, Math.floor(parent.clientWidth * dpr));
            const h = Math.max(1, Math.floor(parent.clientHeight * dpr));
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
              gl.viewport(0, 0, w, h);
            }
          };

          resize();
          const observer = new ResizeObserver(resize);
          if (canvas.parentElement) observer.observe(canvas.parentElement);

          const render = (now: number) => {
            if (disposed) return;
            const dt = Math.min(0.05, (now - lastNow) / 1000);
            lastNow = now;
            if (!prefersReduced) {
              simTime += dt;
            }

            const { bass, mid } = audioEngine.sampleAudioEnergy();
            smoothBass = lerp(smoothBass, bass, 0.08);
            smoothMid = lerp(smoothMid, mid, 0.08);

            const [t1, t2, t3] = targetColorsRef.current;
            for (let i = 0; i < 3; i += 1) {
              currentC1[i] = lerp(currentC1[i], t1[i], 0.045);
              currentC2[i] = lerp(currentC2[i], t2[i], 0.045);
              currentC3[i] = lerp(currentC3[i], t3[i], 0.045);
            }

            const [cxNorm, cyNorm] = getCenterCoords();
            gl.uniform2f(uRes, canvas.width, canvas.height);
            gl.uniform2f(uCenter, cxNorm, cyNorm);
            gl.uniform1f(uTime, simTime);
            gl.uniform1f(uBass, smoothBass);
            gl.uniform1f(uMid, smoothMid);
            gl.uniform1f(uIntensity, intensityRef.current);
            gl.uniform3f(uC1, currentC1[0], currentC1[1], currentC1[2]);
            gl.uniform3f(uC2, currentC2[0], currentC2[1], currentC2[2]);
            gl.uniform3f(uC3, currentC3[0], currentC3[1], currentC3[2]);

            gl.drawArrays(gl.TRIANGLES, 0, 6);
            rafId = window.requestAnimationFrame(render);
          };

          rafId = window.requestAnimationFrame(render);

          return () => {
            disposed = true;
            window.cancelAnimationFrame(rafId);
            observer.disconnect();
            gl.deleteProgram(program);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
          };
        }
      }
    }

    // Graceful Canvas 2D plasma fallback if WebGL is unavailable
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize2d = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(parent.clientWidth * dpr));
      canvas.height = Math.max(1, Math.floor(parent.clientHeight * dpr));
    };
    resize2d();
    const observer2d = new ResizeObserver(resize2d);
    if (canvas.parentElement) observer2d.observe(canvas.parentElement);

    const draw2d = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      if (!prefersReduced) simTime += dt;

      const { bass, mid } = audioEngine.sampleAudioEnergy();
      smoothBass = lerp(smoothBass, bass, 0.08);
      smoothMid = lerp(smoothMid, mid, 0.08);

      const [t1, t2, t3] = targetColorsRef.current;
      for (let i = 0; i < 3; i += 1) {
        currentC1[i] = lerp(currentC1[i], t1[i], 0.05);
        currentC2[i] = lerp(currentC2[i], t2[i], 0.05);
        currentC3[i] = lerp(currentC3[i], t3[i], 0.05);
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const [cxNorm, cyNorm] = getCenterCoords();
      const cx = w * cxNorm;
      const cy = h * (1 - cyNorm);
      const minDim = Math.min(w, h);
      const scale = 1 + smoothBass * 0.14 + Math.sin(simTime * 0.9) * 0.03;

      const blobs: { x: number; y: number; r: number; rgb: RgbTuple; a: number }[] = [
        {
          x: cx + Math.sin(simTime * 0.6) * w * 0.04,
          y: cy + Math.cos(simTime * 0.5) * h * 0.04,
          r: minDim * 0.38 * scale,
          rgb: currentC3,
          a: 0.65 * intensityRef.current,
        },
        {
          x: cx + Math.cos(simTime * 0.75) * w * 0.05,
          y: cy - Math.sin(simTime * 0.65) * h * 0.05,
          r: minDim * 0.31 * (1 + smoothMid * 0.12),
          rgb: currentC2,
          a: 0.6 * intensityRef.current,
        },
        {
          x: cx + Math.sin(simTime * 0.95) * w * 0.03,
          y: cy - h * 0.05 + Math.cos(simTime * 0.8) * h * 0.04,
          r: minDim * 0.25 * scale,
          rgb: currentC1,
          a: 0.72 * intensityRef.current,
        },
      ];

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const b of blobs) {
        const rgbStr = `${Math.round(b.rgb[0] * 255)}, ${Math.round(b.rgb[1] * 255)}, ${Math.round(b.rgb[2] * 255)}`;
        const grad = ctx.createRadialGradient(b.x, b.y, b.r * 0.06, b.x, b.y, b.r);
        grad.addColorStop(0, `rgba(${rgbStr}, ${b.a})`);
        grad.addColorStop(0.5, `rgba(${rgbStr}, ${b.a * 0.4})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      rafId = window.requestAnimationFrame(draw2d);
    };

    rafId = window.requestAnimationFrame(draw2d);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      observer2d.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="vibe-webgl-canvas"
      className={`absolute inset-0 w-full h-full pointer-events-none select-none ${className}`}
    />
  );
}
