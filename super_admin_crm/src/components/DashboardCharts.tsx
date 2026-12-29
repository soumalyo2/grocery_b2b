import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fmtDayMonthShort, fmtInrPaise } from '../utils/formatters';

/**
 * Smooth cubic-out number interpolation using requestAnimationFrame.
 */
export function useAnimatedNumber(target: number, duration = 650): number {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplay(target);
      return;
    }

    const startVal = display;
    const diff = target - startVal;
    if (Math.abs(diff) < 0.001) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(startVal + diff * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, duration]);

  return display;
}

/**
 * Fritsch–Carlson monotone cubic spline SVG path builder (zero overshoot below baselineY).
 */
function buildMonotoneSplinePath(
  pts: Array<{ x: number; y: number }>,
  baselineY: number
): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dxi = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    const dyi = pts[i + 1].y - pts[i].y;
    dx.push(dxi);
    dy.push(dyi);
    m.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(m[i]) < 1e-9) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / m[i];
      const beta = tangents[i + 1] / m[i];
      const s = alpha * alpha + beta * beta;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        tangents[i] = tau * alpha * m[i];
        tangents[i + 1] = tau * beta * m[i];
      }
    }
  }

  let path = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i] / 3;
    const c1x = pts[i].x + h;
    const c1y = Math.min(baselineY, pts[i].y + tangents[i] * h);
    const c2x = pts[i + 1].x - h;
    const c2y = Math.min(baselineY, pts[i + 1].y - tangents[i + 1] * h);
    path += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return path;
}

/**
 * Clean whole-step tick intervals (e.g. ₹0, ₹1L, ₹2L, ₹3L).
 */
function niceCeil(val: number, isCurrency: boolean): { max: number; ticks: number[] } {
  if (val <= 0) {
    return isCurrency
      ? { max: 30000000, ticks: [0, 10000000, 20000000, 30000000] }
      : { max: 4, ticks: [0, 1, 2, 3, 4] };
  }
  if (!isCurrency) {
    const step = Math.max(1, Math.ceil(val / 4));
    const max = step * 4;
    return { max, ticks: [0, step, step * 2, step * 3, max] };
  }

  const rupees = val / 100;
  const mag = Math.pow(10, Math.floor(Math.log10(rupees)));
  const norm = rupees / mag;
  // Pick clean 1, 2, 2.5, 3, 5, 10 multipliers
  let niceNorm = 10;
  let steps = 4;
  if (norm <= 1) {
    niceNorm = 1;
    steps = 4;
  } else if (norm <= 2) {
    niceNorm = 2;
    steps = 4;
  } else if (norm <= 2.5) {
    niceNorm = 2.5;
    steps = 5;
  } else if (norm <= 3) {
    niceNorm = 3;
    steps = 3; // e.g. 0, 1L, 2L, 3L
  } else if (norm <= 5) {
    niceNorm = 5;
    steps = 5;
  }
  const maxRupees = Math.max(4000, niceNorm * mag);
  const stepR = maxRupees / steps;
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    ticks.push(Math.round(i * stepR * 100));
  }
  return { max: maxRupees * 100, ticks };
}

function fmtShortTick(val: number, isCurrency: boolean): string {
  if (!isCurrency) return String(Math.round(val));
  const r = val / 100;
  if (r === 0) return '₹0';
  if (r >= 100000) {
    const l = r / 100000;
    return `₹${Number.isInteger(l) ? l : l.toFixed(1).replace(/\.0$/, '')}L`;
  }
  if (r >= 1000) return `₹${Math.round(r / 1000)}k`;
  return `₹${Math.round(r)}`;
}

function fmtDdMmYyyy(iso: string): string {
  const parts = String(iso || '').slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function BookingVolumeTrendCard({
  trends,
  barMetric,
  onChangeMetric,
  selectedDay,
  onSelectDay,
}: {
  trends: Array<{ day: string; count: number; valuePaise: number }>;
  barMetric: 'value' | 'count';
  onChangeMetric: (m: 'value' | 'count') => void;
  selectedDay: string | null;
  onSelectDay: (day: string) => void;
}) {
  const clipId = useId().replace(/:/g, '');
  const gradId = useId().replace(/:/g, '');
  const plotRef = useRef<HTMLDivElement | null>(null);
  const [plotSize, setPlotSize] = useState({ width: 560, height: 170 });
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  useEffect(() => {
    const el = plotRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setPlotSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isValue = barMetric === 'value';
  const strokeColor = isValue ? '#5D7260' : '#4B6B88';

  const totalMetric = useMemo(
    () => trends.reduce((s, t) => s + (isValue ? t.valuePaise || 0 : t.count || 0), 0),
    [trends, isValue]
  );
  const animatedHeadline = useAnimatedNumber(totalMetric, 650);

  const rawMax = useMemo(
    () => Math.max(0, ...trends.map((t) => (isValue ? t.valuePaise || 0 : t.count || 0))),
    [trends, isValue]
  );
  const { max: niceMax, ticks: yTicks } = useMemo(() => niceCeil(rawMax, isValue), [rawMax, isValue]);

  const avgMetric = trends.length > 0 ? totalMetric / trends.length : 0;

  const svgW = plotSize.width;
  const svgH = plotSize.height;
  const padX = 12;
  const padTop = 10;
  const padBottom = 8;
  const usableW = Math.max(40, svgW - padX * 2);
  const plotH = Math.max(40, svgH - padTop - padBottom);
  const baselineY = padTop + plotH;

  const pts = useMemo(() => {
    return trends.map((d, idx) => {
      const val = isValue ? d.valuePaise || 0 : d.count || 0;
      const x = trends.length === 1 ? padX + usableW / 2 : padX + (idx / (trends.length - 1)) * usableW;
      const y = baselineY - Math.max(0, Math.min(1, val / Math.max(1, niceMax))) * plotH;
      return { x, y, val, d };
    });
  }, [trends, isValue, niceMax, padX, usableW, plotH, baselineY]);

  const linePath = useMemo(() => buildMonotoneSplinePath(pts, baselineY), [pts, baselineY]);
  const areaPath =
    pts.length > 0
      ? `${linePath} L ${pts[pts.length - 1].x.toFixed(2)} ${baselineY} L ${pts[0].x.toFixed(2)} ${baselineY} Z`
      : '';

  const avgY = baselineY - Math.max(0, Math.min(1, avgMetric / Math.max(1, niceMax))) * plotH;
  const peakPt = pts.reduce<(typeof pts)[0] | null>((best, p) => (!best || p.val > best.val ? p : best), null);
  const hoveredPt = pts.find((p) => p.d.day === hoveredDay) || null;
  const halfStep = pts.length > 1 ? usableW / (pts.length - 1) / 2 : usableW / 2;

  // Collision guard for PEAK and AVG right-gutter pills
  let peakPillY = peakPt ? peakPt.y : padTop;
  let avgPillY = avgY;
  if (peakPt && peakPt.val > 0 && avgMetric > 0 && Math.abs(peakPillY - avgPillY) < 22) {
    if (peakPillY <= avgPillY) {
      peakPillY = Math.max(10, peakPillY - 11);
      avgPillY = Math.min(svgH - 10, avgPillY + 11);
    } else {
      avgPillY = Math.max(10, avgPillY - 11);
      peakPillY = Math.min(svgH - 10, peakPillY + 11);
    }
  } else {
    peakPillY = Math.max(10, Math.min(svgH - 10, peakPillY));
    avgPillY = Math.max(10, Math.min(svgH - 10, avgPillY));
  }

  return (
    <div className="raised-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Header & Inline Metric Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0, color: 'var(--pos-charcoal)' }}>
            Booking Volume Trend
          </h3>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, marginTop: 6, flexWrap: 'wrap' }}>
            <span className="tabular" style={{ fontSize: 18, fontWeight: 800, color: 'var(--pos-charcoal)' }}>
              {trends.length} {trends.length === 1 ? 'Day' : 'Days'}
            </span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <span className="tabular" style={{ fontSize: 18, fontWeight: 800, color: 'var(--pos-charcoal)' }}>
                {isValue ? fmtInrPaise(Math.round(animatedHeadline)) : Math.round(animatedHeadline)}
              </span>
              <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.06em' }}>
                {isValue ? 'ACTIVE BOOKING VALUE' : 'ACTIVE ORDERS'}
              </span>
            </div>
          </div>
        </div>

        <div className="period-pills">
          <button
            type="button"
            className={`period-pill ${isValue ? 'active' : ''}`}
            onClick={() => onChangeMetric('value')}
          >
            ₹ Value
          </button>
          <button
            type="button"
            className={`period-pill ${!isValue ? 'active' : ''}`}
            onClick={() => onChangeMetric('count')}
          >
            Orders
          </button>
        </div>
      </div>

      {trends.length === 0 ? (
        <div className="empty-state" style={{ padding: '24px 10px' }}>
          No trend data recorded yet.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 4 }}>
          {/* 3-Column Plot: Y-Axis (44px) | Plot SVG (1fr) | Right Gutter Pills (54px) */}
          <div className="trend-chart-layout">
            {/* Column 1: Y-Axis Ticks */}
            <div className="trend-y-col">
              {yTicks.map((tick) => {
                const ty = baselineY - (tick / Math.max(1, niceMax)) * plotH;
                const topPct = (ty / svgH) * 100;
                return (
                  <span
                    key={tick}
                    className="tabular"
                    style={{
                      position: 'absolute',
                      right: 4,
                      top: `${topPct}%`,
                      transform: 'translateY(-50%)',
                      fontSize: 10,
                      fontWeight: 600,
                      color: 'var(--pos-muted)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {fmtShortTick(tick, isValue)}
                  </span>
                );
              })}
            </div>

            {/* Column 2: 1:1 Pixel SVG Plot */}
            <div ref={plotRef} className="trend-plot-box">
              <svg
                key={`${barMetric}-${trends.length}`}
                width={svgW}
                height={svgH}
                viewBox={`0 0 ${svgW} ${svgH}`}
                style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}
                onMouseLeave={() => setHoveredDay(null)}
              >
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                  </linearGradient>
                  <clipPath id={clipId}>
                    <rect className="chart-area-clip-rect" x={padX} y={0} width={usableW} height={baselineY + 2} />
                  </clipPath>
                </defs>

                {/* Horizontal Gridlines */}
                {yTicks.map((tick) => {
                  const ty = baselineY - (tick / Math.max(1, niceMax)) * plotH;
                  return (
                    <line
                      key={tick}
                      x1={padX}
                      y1={ty}
                      x2={padX + usableW}
                      y2={ty}
                      stroke="var(--pos-border)"
                      strokeDasharray={tick === 0 ? undefined : '4 4'}
                      strokeWidth="1"
                    />
                  );
                })}

                {/* AVG Dashed Line */}
                {avgMetric > 0 && (
                  <line
                    className="chart-avg-line"
                    x1={padX}
                    y1={avgY}
                    x2={padX + usableW}
                    y2={avgY}
                    stroke="var(--pos-muted)"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                )}

                {/* Gradient Area Reveal */}
                {areaPath && <path d={areaPath} fill={`url(#${gradId})`} clipPath={`url(#${clipId})`} />}

                {/* Smooth Spline Stroke */}
                {linePath && (
                  <path
                    className="chart-spline-path"
                    d={linePath}
                    pathLength={1}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Hover Crosshair */}
                {hoveredPt && (
                  <line
                    x1={hoveredPt.x}
                    y1={padTop}
                    x2={hoveredPt.x}
                    y2={baselineY}
                    stroke={strokeColor}
                    strokeOpacity="0.4"
                    strokeDasharray="3 3"
                    strokeWidth="1.2"
                  />
                )}

                {/* Crisp Round Hollow Data Nodes + Invisible Hit Columns */}
                {pts.map((p, idx) => {
                  const isActive = hoveredDay === p.d.day || selectedDay === p.d.day;
                  const hitX = Math.max(0, p.x - halfStep);
                  const hitW = Math.min(svgW - hitX, halfStep * 2);
                  return (
                    <g key={p.d.day}>
                      <circle
                        className="chart-halo-ring"
                        cx={p.x}
                        cy={p.y}
                        r="10"
                        fill={strokeColor}
                        fillOpacity={isActive ? 0.16 : 0}
                        style={{
                          transform: isActive ? 'scale(1)' : 'scale(0.5)',
                          opacity: isActive ? 1 : 0,
                        }}
                      />
                      <circle
                        className="chart-node-dot"
                        cx={p.x}
                        cy={p.y}
                        r={isActive ? 5.5 : 4.5}
                        fill="var(--pos-surface)"
                        stroke={selectedDay === p.d.day ? 'var(--pos-ochre)' : strokeColor}
                        strokeWidth={isActive ? 2.8 : 2.2}
                        style={{ animationDelay: `${200 + idx * 55}ms` }}
                      />
                      <rect
                        x={hitX}
                        y={0}
                        width={hitW}
                        height={svgH}
                        fill="transparent"
                        style={{ cursor: 'pointer', outline: 'none' }}
                        tabIndex={0}
                        aria-label={`${fmtDdMmYyyy(p.d.day)}: ${fmtInrPaise(p.d.valuePaise)}, ${p.d.count} orders`}
                        onMouseEnter={() => setHoveredDay(p.d.day)}
                        onFocus={() => setHoveredDay(p.d.day)}
                        onBlur={() => setHoveredDay((prev) => (prev === p.d.day ? null : prev))}
                        onClick={() => onSelectDay(p.d.day)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectDay(p.d.day);
                          }
                        }}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Clamped Floating Tooltip */}
              {hoveredPt && (() => {
                const sharePct = totalMetric > 0 ? ((hoveredPt.val / totalMetric) * 100).toFixed(1) : '0.0';
                const vsAvgPct = avgMetric > 0 ? Math.round(((hoveredPt.val - avgMetric) / avgMetric) * 100) : 0;
                const leftPct = Math.max(14, Math.min(86, (hoveredPt.x / svgW) * 100));
                return (
                  <div
                    style={{
                      position: 'absolute',
                      top: 2,
                      left: `${leftPct}%`,
                      transform: 'translateX(-50%)',
                      pointerEvents: 'none',
                      zIndex: 20,
                      background: 'var(--pos-surface)',
                      border: '1px solid var(--pos-border)',
                      borderRadius: 10,
                      padding: '7px 10px',
                      boxShadow: '0 10px 26px rgba(26, 46, 64, 0.16)',
                      minWidth: 164,
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ fontWeight: 800, color: 'var(--pos-charcoal)', marginBottom: 3 }}>
                      {fmtDdMmYyyy(hoveredPt.d.day)}
                    </div>
                    <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                      <span style={{ color: 'var(--pos-muted)' }}>Value</span>
                      <strong>{fmtInrPaise(hoveredPt.d.valuePaise)}</strong>
                    </div>
                    <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                      <span style={{ color: 'var(--pos-muted)' }}>Orders</span>
                      <strong>{hoveredPt.d.count}</strong>
                    </div>
                    <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 3, paddingTop: 3, borderTop: '1px solid var(--pos-border)' }}>
                      <span style={{ color: 'var(--pos-muted)' }}>Share · vs Avg</span>
                      <strong style={{ color: vsAvgPct >= 0 ? 'var(--pos-sage)' : 'var(--pos-due)' }}>
                        {sharePct}% · {vsAvgPct >= 0 ? `+${vsAvgPct}%` : `${vsAvgPct}%`}
                      </strong>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Column 3: Right Gutter PEAK & AVG Pills with Collision Guard */}
            <div className="trend-pill-col">
              {peakPt && peakPt.val > 0 && (
                <span
                  className="trend-ref-pill chart-ref-pill"
                  title={`Peak: ${isValue ? fmtInrPaise(peakPt.val) : `${peakPt.val} orders`} on ${fmtDayMonthShort(peakPt.d.day)}`}
                  style={{
                    top: `${(peakPillY / svgH) * 100}%`,
                    background: isValue ? 'rgba(93, 114, 96, 0.14)' : 'rgba(75, 107, 136, 0.14)',
                    border: `1px solid ${strokeColor}`,
                    color: strokeColor,
                  }}
                >
                  PEAK
                </span>
              )}
              {avgMetric > 0 && (
                <span
                  className="trend-ref-pill chart-ref-pill"
                  title={`Avg: ${isValue ? fmtInrPaise(Math.round(avgMetric)) : avgMetric.toFixed(1)} / day`}
                  style={{
                    top: `${(avgPillY / svgH) * 100}%`,
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--pos-border)',
                    color: 'var(--pos-muted)',
                  }}
                >
                  AVG
                </span>
              )}
            </div>
          </div>

          {/* X-Axis Dates Aligned Under Plot Column */}
          <div style={{ display: 'grid', gridTemplateColumns: '44px minmax(0, 1fr) 54px', gap: 4 }}>
            <div />
            <div style={{ position: 'relative', height: 16 }}>
              {pts.map((p) => {
                const isActive = hoveredDay === p.d.day || selectedDay === p.d.day;
                const leftPct = (p.x / svgW) * 100;
                return (
                  <span
                    key={p.d.day}
                    className="tabular"
                    style={{
                      position: 'absolute',
                      left: `${leftPct}%`,
                      transform: 'translateX(-50%)',
                      fontSize: 10,
                      fontWeight: isActive ? 800 : 600,
                      color: isActive ? 'var(--pos-charcoal)' : 'var(--pos-muted)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {fmtDayMonthShort(p.d.day)}
                  </span>
                );
              })}
            </div>
            <div />
          </div>
        </div>
      )}
    </div>
  );
}

export function HubShareCard({
  hubs,
  locationFilter,
  onSelectLocationFilter,
}: {
  hubs: Array<{ locationId: string; locationName: string; val: number; color: string }>;
  locationFilter: string;
  onSelectLocationFilter: (locId: string) => void;
}) {
  const [hoveredHubId, setHoveredHubId] = useState<string | null>(null);
  const [pinnedHubId, setPinnedHubId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const totalVal = useMemo(() => hubs.reduce((s, h) => s + (h.val || 0), 0), [hubs]);

  const enriched = useMemo(() => {
    const sorted = [...hubs].sort((a, b) => b.val - a.val);
    return sorted.map((h) => {
      const exactPct = totalVal > 0 ? (h.val / totalVal) * 100 : 0;
      const color = h.locationId === 'loc_kolkata' ? 'var(--hub-kolkata-color)' : h.color;
      return { ...h, exactPct, color };
    });
  }, [hubs, totalVal]);

  const activeId = hoveredHubId || pinnedHubId || locationFilter || null;
  const displayHub = enriched.find((h) => h.locationId === activeId) || enriched[0] || null;

  const animPct = useAnimatedNumber(displayHub ? displayHub.exactPct : 0, 500);
  const animVal = useAnimatedNumber(displayHub ? displayHub.val : 0, 500);

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;

  return (
    <div className="raised-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0, color: 'var(--pos-charcoal)' }}>
          Hub Share (%)
        </h3>
        {(locationFilter || pinnedHubId) && (
          <button
            type="button"
            className="period-pill active"
            onClick={() => {
              setPinnedHubId(null);
              if (locationFilter) onSelectLocationFilter('');
            }}
          >
            Clear Hub
          </button>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 1, flexWrap: 'wrap' }}>
        <svg width="118" height="118" viewBox="0 0 116 116" style={{ overflow: 'visible', flexShrink: 0 }}>
          <circle cx="58" cy="58" r={radius} fill="none" stroke="var(--pos-border)" strokeWidth="14" />
          {enriched.map((h, idx) => {
            const rawDash = (h.exactPct / 100) * circumference;
            const visualDash = h.val > 0 ? Math.max(3, rawDash) : 0;
            const dashOffset = -cumulativeOffset;
            cumulativeOffset += rawDash;
            const isActive = activeId === h.locationId;
            const isDimmed = activeId !== null && !isActive;

            return (
              <circle
                key={h.locationId}
                cx="58"
                cy="58"
                r={radius}
                fill="none"
                stroke={h.color}
                strokeWidth={isActive ? 18 : 14}
                strokeDasharray={mounted ? `${visualDash} ${circumference - visualDash}` : `0 ${circumference}`}
                strokeDashoffset={dashOffset}
                style={{
                  cursor: 'pointer',
                  opacity: isDimmed ? 0.32 : 1,
                  transformOrigin: '58px 58px',
                  transform: isActive ? 'rotate(-90deg) scale(1.04)' : 'rotate(-90deg) scale(1)',
                  transition: `stroke-dasharray 850ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms, stroke-width 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)`,
                }}
                onMouseEnter={() => setHoveredHubId(h.locationId)}
                onMouseLeave={() => setHoveredHubId(null)}
                onClick={() => setPinnedHubId((prev) => (prev === h.locationId ? null : h.locationId))}
              />
            );
          })}

          <text x="58" y="51" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="var(--pos-charcoal)" className="tabular">
            {displayHub ? `${animPct.toFixed(1)}%` : '0%'}
          </text>
          <text x="58" y="65" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--pos-muted)" className="tabular">
            {displayHub ? fmtInrPaise(Math.round(animVal)) : '₹0.00'}
          </text>
          <text x="58" y="77" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--pos-muted)">
            {displayHub ? displayHub.locationName.split(' ')[0] : ''}
          </text>
        </svg>

        {/* Borderless Interactive Legend */}
        <div style={{ flex: 1, minWidth: 165, display: 'grid', gap: 3 }}>
          {enriched.map((h) => {
            const isActive = activeId === h.locationId || (activeId === null && displayHub?.locationId === h.locationId);
            const isDimmed = activeId !== null && activeId !== h.locationId;
            return (
              <div key={h.locationId} style={{ display: 'grid', gap: 2 }}>
                <button
                  type="button"
                  className="chart-legend-row"
                  style={{
                    backgroundColor: isActive ? 'var(--bg-inset)' : 'transparent',
                    opacity: isDimmed ? 0.48 : 1,
                    fontWeight: isActive ? 700 : 500,
                  }}
                  onMouseEnter={() => setHoveredHubId(h.locationId)}
                  onMouseLeave={() => setHoveredHubId(null)}
                  onFocus={() => setHoveredHubId(h.locationId)}
                  onBlur={() => setHoveredHubId(null)}
                  onClick={() => setPinnedHubId((prev) => (prev === h.locationId ? null : h.locationId))}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span style={{ width: 9, height: 9, borderRadius: 99, background: h.color, flexShrink: 0 }} />
                    <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.locationName}
                    </span>
                  </span>
                  <span className="tabular" style={{ fontSize: 11.5, fontWeight: 700, flexShrink: 0 }}>
                    {isActive ? `${fmtInrPaise(h.val)} • ` : ''}
                    {h.exactPct.toFixed(1)}%
                  </span>
                </button>
                {pinnedHubId === h.locationId && (
                  <div style={{ paddingLeft: 28 }}>
                    <button
                      type="button"
                      onClick={() => onSelectLocationFilter(locationFilter === h.locationId ? '' : h.locationId)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        fontSize: 11,
                        fontWeight: 700,
                        color: 'var(--pos-steel)',
                        cursor: 'pointer',
                      }}
                    >
                      {locationFilter === h.locationId ? 'Clear dashboard filter' : 'Filter dashboard →'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
