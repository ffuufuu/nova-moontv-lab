'use client';

/* eslint-disable no-console */

import { useState } from 'react';

export interface DanmakuComposerInput {
  content: string;
  color: number;
  mode: number;
  time: number;
}

interface DanmakuComposerProps {
  currentTime: number;
  onSend: (
    input: DanmakuComposerInput
  ) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const COLORS: Array<{ value: number; hex: string; name: string }> = [
  { value: 16777215, hex: '#FFFFFF', name: '白' },
  { value: 16776960, hex: '#FFFF00', name: '黄' },
  { value: 16711680, hex: '#FF0000', name: '红' },
  { value: 65280, hex: '#00FF00', name: '绿' },
  { value: 255, hex: '#0000FF', name: '蓝' },
  { value: 16711935, hex: '#FF00FF', name: '粉' },
];

const MODES: Array<{ value: number; label: string }> = [
  { value: 0, label: '滚动' },
  { value: 1, label: '顶部' },
  { value: 2, label: '底部' },
];

const MAX_LEN = 50;

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
}

export default function DanmakuComposer({
  currentTime,
  onSend,
  onClose,
}: DanmakuComposerProps) {
  const [text, setText] = useState('');
  const [color, setColor] = useState(COLORS[0].value);
  const [mode, setMode] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const content = text.trim();
    if (!content || sending) {
      return;
    }
    setSending(true);
    setError(null);
    try {
      const result = await onSend({
        content,
        color,
        mode,
        time: currentTime,
      });
      if (!result.ok) {
        setError(result.error || '发送失败');
        return;
      }
      setText('');
    } catch (e) {
      console.error('发送弹幕失败:', e);
      setError('发送失败，稍后再试');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className='absolute left-1/2 bottom-[72px] -translate-x-1/2 z-[900] w-[min(92%,520px)] rounded-xl bg-black/82 backdrop-blur-md ring-1 ring-white/15 p-2.5 text-white shadow-2xl'>
      <div className='flex items-center justify-between mb-2'>
        <p className='text-[11px] text-white/55'>
          发弹幕 · 落在 {formatTime(currentTime)}
        </p>
        <button
          type='button'
          onClick={onClose}
          className='w-5 h-5 flex items-center justify-center rounded-full text-white/60 hover:text-white text-[11px]'
          aria-label='关闭发送框'
        >
          ×
        </button>
      </div>

      <div className='flex items-center gap-1.5'>
        <input
          type='text'
          value={text}
          maxLength={MAX_LEN}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder='发个友善的弹幕见证当下'
          className='flex-1 min-w-0 rounded-lg bg-white/12 px-2.5 py-1.5 text-[12px] text-white placeholder:text-white/35 outline-none focus:bg-white/18'
        />
        <span className='shrink-0 text-[10px] tabular-nums text-white/35'>
          {text.length}/{MAX_LEN}
        </span>
        <button
          type='button'
          onClick={() => void submit()}
          disabled={!text.trim() || sending}
          className='shrink-0 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors disabled:opacity-45'
          style={{ backgroundColor: '#00a1d6' }}
        >
          {sending ? '发送中' : '发送'}
        </button>
      </div>

      <div className='mt-2 flex items-center justify-between gap-2'>
        <div className='flex items-center gap-1.5'>
          {COLORS.map((c) => (
            <button
              key={c.value}
              type='button'
              onClick={() => setColor(c.value)}
              className={`w-4 h-4 rounded-full transition-transform ${color === c.value
                ? 'ring-2 ring-white scale-110'
                : 'ring-1 ring-white/25'
                }`}
              style={{ backgroundColor: c.hex }}
              title={c.name}
              aria-label={c.name}
            />
          ))}
        </div>
        <div className='flex items-center gap-1'>
          {MODES.map((m) => (
            <button
              key={m.value}
              type='button'
              onClick={() => setMode(m.value)}
              className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${mode === m.value
                ? 'bg-white/20 text-white'
                : 'text-white/45 hover:text-white/75'
                }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className='mt-2 text-[10px] text-rose-300'>{error}</p>}
    </div>
  );
}
