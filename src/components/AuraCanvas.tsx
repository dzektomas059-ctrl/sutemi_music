import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';

interface AuraCanvasProps {
  colors: [string, string, string];
  intensity?: number;
  className?: string;
}

export function AuraCanvas({
  colors,
  intensity = 1,
  className = 'absolute inset-0 w-full h-full pointer-events-none',
}: AuraCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const colorsRef = useRef(colors);
  const intensityRef = useRef(intensity);

  useEffect(() => {
    colorsRef.current = colors;
  }, [colors]);

  useEffect(() => {
    intensityRef.current = intensity;
  }, [intensity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let smoothedBass = 0.15;
    let smoothedMid = 0.15;
    let phase = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(320, Math.floor(rect.width * dpr));
      canvas.height = Math.max(240, Math.floor(rect.height * dpr));
    };

    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
      const { width, height } = canvas;
      const energy = audioEngine.sampleAudioEnergy();
      smoothedBass += (energy.bass - smoothedBass) * 0.12;
      smoothedMid += (energy.mid - smoothedMid) * 0.1;
      phase += 0.008 + smoothedBass * 0.012;

      ctx.clearRect(0, 0, width, height);

      const [c1, c2, c3] = colorsRef.current;
      const mult = intensityRef.current;
      const cx = width * 0.52;
      const cy = height * 0.4;
      const baseRadius = Math.min(width, height) * (0.4 + smoothedBass * 0.14) * mult;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Primary yellow/bright core blob
      const x1 = cx + Math.cos(phase) * (width * 0.06);
      const y1 = cy + Math.sin(phase * 0.9) * (height * 0.05);
      const g1 = ctx.createRadialGradient(x1, y1, baseRadius * 0.08, x1, y1, baseRadius * 1.15);
      g1.addColorStop(0, `${c1}CC`);
      g1.addColorStop(0.5, `${c1}44`);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.beginPath();
      ctx.arc(x1, y1, baseRadius * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Secondary magenta/harmonic lobe
      const x2 = cx - Math.sin(phase * 0.7) * (width * 0.1);
      const y2 = cy + Math.cos(phase * 1.1) * (height * 0.08);
      const r2 = baseRadius * (1.28 + smoothedMid * 0.25);
      const g2 = ctx.createRadialGradient(x2, y2, r2 * 0.1, x2, y2, r2);
      g2.addColorStop(0, `${c2}AA`);
      g2.addColorStop(0.55, `${c2}3D`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(x2, y2, r2, 0, Math.PI * 2);
      ctx.fill();

      // Tertiary deep ambient halo
      const x3 = cx + Math.sin(phase * 0.5) * (width * 0.09);
      const y3 = cy - Math.cos(phase * 0.6) * (height * 0.07);
      const r3 = baseRadius * 1.55;
      const g3 = ctx.createRadialGradient(x3, y3, r3 * 0.1, x3, y3, r3);
      g3.addColorStop(0, `${c3}99`);
      g3.addColorStop(0.6, `${c3}28`);
      g3.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g3;
      ctx.beginPath();
      ctx.arc(x3, y3, r3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="aura-canvas"
      className={`${className} blur-[48px] opacity-90`}
      aria-hidden="true"
    />
  );
}
