import React from 'react';

interface SkeuoDialGaugeProps {
  value: number; // 0 to 100
  label?: string;
  size?: number;
  tone?: 'teal' | 'emerald' | 'amber' | 'sky' | 'rose';
  darkSurface?: boolean;
  displayValue?: string;
}

const TONE_COLORS: Record<
  NonNullable<SkeuoDialGaugeProps['tone']>,
  { stroke: string; text: string }
> = {
  teal: { stroke: '#0e9aa1', text: 'text-slate-900 dark:text-white' },
  emerald: { stroke: '#059669', text: 'text-slate-900 dark:text-white' },
  amber: { stroke: '#d97706', text: 'text-slate-900 dark:text-white' },
  sky: { stroke: '#0284c7', text: 'text-slate-900 dark:text-white' },
  rose: { stroke: '#e11d48', text: 'text-rose-600 dark:text-rose-400' },
};

export default function SkeuoDialGauge({
  value,
  label,
  size = 64,
  tone = 'teal',
  darkSurface = false,
  displayValue,
}: SkeuoDialGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const stroke = size >= 80 ? 5 : 4;
  const radius = (size - stroke * 2) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const colors = TONE_COLORS[tone];

  return (
    <div
      className="relative shrink-0 flex items-center justify-center"
      style={{ width: size, height: size }}
      aria-label={label ? `${label}: ${clamped}%` : `${clamped}%`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={darkSurface ? 'rgba(255,255,255,0.1)' : 'rgba(148,163,184,0.22)'}
          strokeWidth={stroke}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={colors.stroke}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
        <span
          className={`font-semibold tracking-tight tabular-nums leading-none ${
            size >= 80 ? 'text-lg' : size >= 60 ? 'text-xs' : 'text-[11px]'
          } ${darkSurface ? 'text-white' : colors.text}`}
        >
          {displayValue ?? `${clamped}%`}
        </span>
        {label && size >= 78 && (
          <span
            className={`text-[9px] font-medium mt-0.5 leading-none ${
              darkSurface ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {label}
          </span>
        )}
      </div>
    </div>
  );
}
