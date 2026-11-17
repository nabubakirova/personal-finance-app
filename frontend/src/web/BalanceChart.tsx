import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { money, sum } from './sample';
import type { Transaction } from './sample';

type Point = { day: number; value: number };
type Props = { items: Pick<Transaction, 'day' | 'amount'>[]; short: string; days: number; through: number };

function smoothLine(ctx: CanvasRenderingContext2D, points: Point[], x: (day: number) => number, y: (amount: number) => number) {
  const [first, ...rest] = points;
  ctx.moveTo(x(first.day), y(first.value));
  rest.forEach((point, index) => {
    const previous = points[index];
    const middle = (x(previous.day) + x(point.day)) / 2;
    ctx.bezierCurveTo(middle, y(previous.value), middle, y(point.value), x(point.day), y(point.value));
  });
}

export function BalanceChart({ items, short, days, through }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [activeDay, setActiveDay] = useState<number>();
  const balances = Array.from({ length: through + 1 }, (_, day) => ({
    day,
    value: sum(items.filter((item) => item.day <= day)),
  }));
  const end = balances[through].value;
  const values = balances.map((point) => point.value);
  const range = Math.max(1, Math.max(...values) - Math.min(...values));
  const magnitude = 10 ** Math.floor(Math.log10(range / 4));
  const step = Math.ceil(range / 4 / magnitude) * magnitude;
  const low = Math.floor(Math.min(...values) / step) * step;
  const high = Math.max(low + step, Math.ceil(Math.max(...values) / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => low + index * step);
  const active = activeDay == null ? undefined : balances[activeDay];

  function scrub(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setActiveDay(Math.max(0, Math.min(through, Math.round((event.clientX - bounds.left) / bounds.width * days))));
  }

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    function draw() {
      if (!element || !ctx) return;
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = window.devicePixelRatio || 1;
      element.width = width * dpr;
      element.height = height * dpr;
      ctx.scale(dpr, dpr);
      const x = (day: number) => 3 + (width - 6) * day / days;
      const y = (amount: number) => 9 + (height - 18) * (high - amount) / (high - low);
      const dayMode = document.documentElement.dataset.theme === 'day';

      for (const tick of ticks) {
        const level = y(tick);
        ctx.beginPath();
        ctx.strokeStyle = dayMode ? '#DCE3EF' : '#263453';
        ctx.moveTo(0, level);
        ctx.lineTo(width, level);
        ctx.stroke();
      }

      const fill = ctx.createLinearGradient(0, 0, 0, height);
      fill.addColorStop(0, dayMode ? 'rgba(91, 105, 185, .23)' : 'rgba(168, 181, 255, .38)');
      fill.addColorStop(1, 'rgba(168, 181, 255, 0)');
      ctx.beginPath();
      smoothLine(ctx, balances, x, y);
      ctx.lineTo(x(through), height);
      ctx.lineTo(x(0), height);
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.beginPath();
      smoothLine(ctx, balances, x, y);
      ctx.strokeStyle = dayMode ? '#5968B9' : '#A8B5FF';
      ctx.lineWidth = 2.4;
      ctx.shadowColor = '#A8B5FF55';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.arc(x(through), y(end), 4, 0, Math.PI * 2);
      ctx.fillStyle = dayMode ? '#5968B9' : '#A8B5FF';
      ctx.fill();

      if (active) {
        ctx.beginPath();
        ctx.strokeStyle = '#b4c4ea';
        ctx.lineWidth = 1;
        ctx.moveTo(x(active.day), 8);
        ctx.lineTo(x(active.day), height - 8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x(active.day), y(active.value), 4, 0, Math.PI * 2);
        ctx.fillStyle = dayMode ? '#253458' : '#F1F4FF';
        ctx.fill();
      }
    }
    const observer = new ResizeObserver(draw);
    const themeObserver = new MutationObserver(draw);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    observer.observe(element);
    draw();
    return () => { observer.disconnect(); themeObserver.disconnect(); };
  }, [active, balances, days, high, low, through, ticks]);

  return (
    <>

      <div className="chart-wrap">
        <div className="axis-labels" aria-hidden>{ticks.map((tick) => <span key={tick} style={{ top: `calc(9px + (100% - 18px) * ${(high - tick) / (high - low)})` }}>{money(tick).replace(/\.00$/, '')}</span>)}</div>
        <div className="chart-plot">
          <canvas ref={canvas} tabIndex={0} aria-label={`Net activity through ${short} ${through}: ${money(end)}. Use left and right arrows to explore.`}
            onFocus={() => setActiveDay(through)}
            onBlur={() => setActiveDay(undefined)}
            onPointerDown={(event) => {
              if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture(event.pointerId);
              scrub(event);
            }}
            onPointerMove={scrub}
            onPointerCancel={() => setActiveDay(undefined)}
            onPointerLeave={(event) => { if (event.pointerType === 'mouse' && document.activeElement !== event.currentTarget) setActiveDay(undefined); }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              setActiveDay((day) => Math.max(0, Math.min(through, (day ?? through) + (event.key === 'ArrowRight' ? 1 : -1))));
            }}
          />
          {active && <div className="chart-tooltip" role="status" style={{ left: `clamp(0px, ${active.day / days * 100}%, 100% - 108px)` }}><span>{active.day ? `${short} ${active.day}` : 'Month start'}</span><strong>{money(active.value)}</strong></div>}
          <div className="chart-dates"><span>{short} 1</span><span>{short} 8</span><span>{short} 15</span><span>{short} 22</span><span>{short} {days}</span></div>
        </div>
      </div>
    </>
  );
}
