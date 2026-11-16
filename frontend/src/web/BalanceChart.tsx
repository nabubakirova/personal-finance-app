import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { money, people, sum } from './sample';
import type { Person, Transaction } from './sample';

type Point = { day: number; value: number };
type Props = { items: Transaction[]; short: string; days: number; through: number; upcoming: number; scope: 'Household' | 'Individual' };

function smoothLine(ctx: CanvasRenderingContext2D, points: Point[], x: (day: number) => number, y: (amount: number) => number) {
  const [first, ...rest] = points;
  ctx.moveTo(x(first.day), y(first.value));
  rest.forEach((point, index) => {
    const previous = points[index];
    const middle = (x(previous.day) + x(point.day)) / 2;
    ctx.bezierCurveTo(middle, y(previous.value), middle, y(point.value), x(point.day), y(point.value));
  });
}

export function BalanceChart({ items, short, days, through, upcoming, scope }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [activeDay, setActiveDay] = useState<number>();
  const balances = Array.from({ length: through + 1 }, (_, day) => {
    const toDate = items.filter((item) => item.day <= day);
    // Starting cash is included in the balance chart, while savings measures this month's activity.
    const you = 240 + sum(toDate.filter((item) => item.person === 'You'));
    const partner = scope === 'Household' ? 1560 + sum(toDate.filter((item) => item.person === 'Partner')) : 0;
    return { day, value: you + partner, You: you, Partner: partner };
  });
  const end = balances[through].value;
  const forecast = end - upcoming;
  const values = balances.flatMap((point) => [point.value, point.You, point.Partner]);
  const step = 2000;
  const low = Math.floor(Math.min(0, forecast, ...values) / step) * step;
  const high = Math.max(4000, Math.ceil(Math.max(forecast, ...values) / 500) * 500);
  const ticks = Array.from({ length: Math.floor((high - low) / step) + 1 }, (_, index) => low + index * step);
  const active = activeDay == null ? undefined : balances[activeDay] ?? {
    day: activeDay,
    value: end + (forecast - end) * (activeDay - through) / (days - through),
  };
  const paydays = items.filter((item) => item.category === 'Income' && item.status === 'Recurring');

  function scrub(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setActiveDay(Math.max(0, Math.min(days, Math.round((event.clientX - bounds.left) / bounds.width * days))));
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

      for (const tick of ticks) {
        const level = y(tick);
        ctx.beginPath();
        ctx.strokeStyle = '#263453';
        ctx.moveTo(0, level);
        ctx.lineTo(width, level);
        ctx.stroke();
      }

      const fill = ctx.createLinearGradient(0, 0, 0, height);
      fill.addColorStop(0, 'rgba(108, 141, 255, .38)');
      fill.addColorStop(1, 'rgba(108, 141, 255, 0)');
      ctx.beginPath();
      smoothLine(ctx, balances, x, y);
      ctx.lineTo(x(through), height);
      ctx.lineTo(x(0), height);
      ctx.fillStyle = fill;
      ctx.fill();

      (Object.keys(people) as Person[]).forEach((person) => {
        if (!items.some((item) => item.person === person)) return;
        ctx.beginPath();
        smoothLine(ctx, balances.map((point) => ({ day: point.day, value: point[person] })), x, y);
        ctx.strokeStyle = people[person].color;
        ctx.lineWidth = 1.25;
        ctx.globalAlpha = .65;
        ctx.stroke();
        ctx.globalAlpha = 1;
      });

      ctx.beginPath();
      smoothLine(ctx, balances, x, y);
      ctx.strokeStyle = '#a9bcff';
      ctx.lineWidth = 2.4;
      ctx.shadowColor = '#686aff';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;

      if (through < days) {
        ctx.beginPath();
        ctx.setLineDash([2, 5]);
        ctx.strokeStyle = '#8393c1';
        ctx.lineWidth = 1.5;
        ctx.moveTo(x(through), y(end));
        ctx.lineTo(x(days), y(forecast));
        ctx.stroke();
        ctx.setLineDash([]);
      }

      paydays.forEach((item) => {
        ctx.beginPath();
        ctx.fillStyle = people[item.person].color;
        ctx.arc(x(item.day), y(balances[item.day].value), 4, 0, Math.PI * 2);
        ctx.fill();
      });
      if (active) {
        ctx.beginPath();
        ctx.strokeStyle = '#b4c4ea';
        ctx.lineWidth = 1;
        ctx.moveTo(x(active.day), 8);
        ctx.lineTo(x(active.day), height - 8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x(active.day), y(active.value), 4, 0, Math.PI * 2);
        ctx.fillStyle = '#eef4ff';
        ctx.fill();
      }
    }
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [active, balances, days, end, forecast, high, items, low, paydays, through, ticks]);

  return (
    <>
      <div className="chart-legend"><span><i className="total-dot" />Balance</span>{(Object.keys(people) as Person[]).filter((person) => items.some((item) => item.person === person)).map((person) => <span key={person}><i style={{ background: people[person].color }} />{person}</span>)}{through < days && <span><i className="forecast-dot" />Forecast</span>}</div>
      <div className="chart-wrap">
        <div className="axis-labels" aria-hidden>{ticks.map((tick) => <span key={tick} style={{ top: `calc(9px + (100% - 18px) * ${(high - tick) / (high - low)})` }}>{tick === 0 ? '$0' : `${tick < 0 ? '−' : ''}$${Math.abs(tick) / 1000}k`}</span>)}</div>
        <div className="chart-plot">
          <canvas ref={canvas} tabIndex={0} aria-label={`Running balance through ${short} ${through}: ${money(end)}. Use left and right arrows to explore.`}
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
              setActiveDay((day) => Math.max(0, Math.min(days, (day ?? through) + (event.key === 'ArrowRight' ? 1 : -1))));
            }}
          />
          {active && <div className="chart-tooltip" role="status" style={{ left: `clamp(0px, ${active.day / days * 100}%, 100% - 108px)` }}><span>{active.day ? `${short} ${active.day}` : 'Month start'}{active.day > through && ' · Forecast'}</span><strong>{money(active.value)}</strong>{paydays.filter((item) => item.day === active.day).map((item) => <span key={item.id} style={{ color: people[item.person].color }}>{item.person} · Payday</span>)}</div>}
          <div className="chart-dates"><span>{short} 1</span><span>{short} 8</span><span>{short} 15</span><span>{short} 22</span><span>{short} {days}</span></div>
        </div>
      </div>
    </>
  );
}
