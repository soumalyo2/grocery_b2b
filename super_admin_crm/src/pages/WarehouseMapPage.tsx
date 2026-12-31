import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Maximize2,
  Minus,
  Plus,
  ShieldCheck,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { crmApi, formatRupees } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { WarehouseCanvasToolbar } from '../components/warehouse-map/WarehouseCanvasToolbar';
import { AddWarehouseModal } from '../components/warehouse-map/AddWarehouseModal';
import { WarehouseDetailModal } from '../components/warehouse-map/WarehouseDetailModal';
import type {
  CanvasNote,
  CanvasNoteTone,
  HubCanvasSummary,
  WarehouseMapPayload,
  WarehouseNode,
} from '../../../shared/types/warehouseMap';

interface Props {
  token: string;
  refreshSignal: number;
  sseConnected: boolean;
  initialFocusHubId?: string;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info' | 'warning') => void;
}

interface Pt {
  x: number;
  y: number;
}

interface Particle {
  id: string;
  pathKey: string;
  color: string;
  reverse?: boolean;
  startedAt: number;
}

const CARD_W = {
  root: 260,
  hub: 256,
  wh: 238,
  note: 210,
};
const CARD_H = {
  root: 112,
  hub: 132,
  wh: 128,
};

function computeTreeLayout(hubs: HubCanvasSummary[], warehouses: WarehouseNode[], notes: CanvasNote[]): Record<string, Pt> {
  const pos: Record<string, Pt> = {};
  const hubSpacing = 440;
  const startX = -((Math.max(1, hubs.length) - 1) * hubSpacing) / 2;

  pos['super_admin'] = { x: -CARD_W.root / 2, y: 40 };

  hubs.forEach((h, idx) => {
    const hx = startX + idx * hubSpacing - CARD_W.hub / 2;
    const hy = 230;
    pos[`hub:${h.hubId}`] = { x: hx, y: hy };

    const sheds = warehouses.filter((w) => w.hubId === h.hubId);
    const shedSpacing = 264;
    const shedStart = hx + CARD_W.hub / 2 - ((Math.max(1, sheds.length) - 1) * shedSpacing) / 2;
    sheds.forEach((w, sIdx) => {
      pos[`wh:${w.id}`] = {
        x: shedStart + sIdx * shedSpacing - CARD_W.wh / 2,
        y: 445,
      };
    });
  });

  notes.forEach((n, idx) => {
    pos[`note:${n.id}`] = {
      x: 420 + (idx % 2) * 230,
      y: 40 + Math.floor(idx / 2) * 165,
    };
  });

  return pos;
}

function bezierPath(a: Pt, b: Pt): string {
  const dy = Math.max(60, Math.abs(b.y - a.y) * 0.55);
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + dy}, ${b.x} ${b.y - dy}, ${b.x} ${b.y}`;
}

export function WarehouseMapPage({
  token,
  refreshSignal,
  sseConnected,
  initialFocusHubId = '',
  onNotify,
}: Props) {
  const [data, setData] = useState<WarehouseMapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [positions, setPositions] = useState<Record<string, Pt>>({});
  const [pan, setPan] = useState<Pt>({ x: 520, y: 40 });
  const [zoom, setZoom] = useState(0.92);
  const [focusedHubId, setFocusedHubId] = useState(initialFocusHubId);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFlowPanel, setShowFlowPanel] = useState(false);
  const [previewFlow, setPreviewFlow] = useState(false);

  const [selectedWhId, setSelectedWhId] = useState<string | null>(null);
  const [showAddWh, setShowAddWh] = useState(false);
  const [pendingReassign, setPendingReassign] = useState<{
    wh: WarehouseNode;
    targetHub: HubCanvasSummary;
  } | null>(null);

  // Port-drag state (empty shed reassignment)
  const [portDrag, setPortDrag] = useState<{
    wh: WarehouseNode;
    startPt: Pt;
    currWorld: Pt;
    hoverHubId: string | null;
  } | null>(null);

  // Particles
  const [particles, setParticles] = useState<Particle[]>([]);
  const pathRefs = useRef<Record<string, SVGPathElement | null>>({});
  const particleDotRefs = useRef<Record<string, SVGCircleElement | null>>({});

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStateRef = useRef<{
    type: 'node' | 'pan' | 'port' | null;
    nodeKey?: string;
    wh?: WarehouseNode;
    startClient: Pt;
    startVal: Pt;
    moved: boolean;
  }>({ type: null, startClient: { x: 0, y: 0 }, startVal: { x: 0, y: 0 }, moved: false });

  const loadMap = useCallback(async () => {
    try {
      const res = await crmApi.getWarehouseMap(token);
      setData(res);
      const defaults = computeTreeLayout(res.hubs, res.warehouses, res.notes);
      const savedMap: Record<string, Pt> = {};
      for (const l of res.layouts) {
        savedMap[l.nodeKey] = { x: l.x, y: l.y };
      }
      setPositions((prev) => ({ ...defaults, ...prev, ...savedMap }));
    } catch (err: any) {
      onNotify(err?.message || 'Failed to load Warehouse Map', 'error');
    } finally {
      setLoading(false);
    }
  }, [token, onNotify]);

  useEffect(() => {
    void loadMap();
  }, [loadMap, refreshSignal]);

  // Spawn live particle whenever refreshSignal ticks from SSE
  useEffect(() => {
    if (!data || refreshSignal === 0) return;
    const latest = data.recentFlows[0];
    if (!latest) return;
    const pId = `p_${Date.now()}_${Math.random()}`;
    const isIn = latest.qtyDeltaMilli >= 0;
    setParticles((prev) => [
      ...prev.slice(-14),
      {
        id: pId,
        pathKey: `hub:${latest.hubId}->wh:${latest.warehouseId}`,
        color: isIn ? '#5D7260' : '#B44332',
        reverse: !isIn,
        startedAt: performance.now(),
      },
    ]);
  }, [refreshSignal, data]);

  // Dry-run Preview Flow simulator
  useEffect(() => {
    if (!previewFlow || !data || data.warehouses.length === 0) return;
    const iv = setInterval(() => {
      const wh = data.warehouses[Math.floor(Math.random() * data.warehouses.length)];
      if (!wh) return;
      const isIn = Math.random() > 0.45;
      setParticles((prev) => [
        ...prev.slice(-12),
        {
          id: `sim_${Date.now()}_${Math.random()}`,
          pathKey: `hub:${wh.hubId}->wh:${wh.id}`,
          color: isIn ? '#5D7260' : '#4B6B88',
          reverse: !isIn,
          startedAt: performance.now(),
        },
      ]);
    }, 900);
    return () => clearInterval(iv);
  }, [previewFlow, data]);

  // Animate particles smoothly along SVG bezier paths
  useEffect(() => {
    if (particles.length === 0) return;
    let raf = 0;
    const duration = 1200;
    const tick = (now: number) => {
      const alive: Particle[] = [];
      for (const p of particles) {
        const elapsed = now - p.startedAt;
        if (elapsed >= duration) continue;
        alive.push(p);
        const pathEl = pathRefs.current[p.pathKey];
        const dotEl = particleDotRefs.current[p.id];
        if (pathEl && dotEl) {
          const total = pathEl.getTotalLength();
          const t = elapsed / duration;
          const dist = p.reverse ? total * (1 - t) : total * t;
          const pt = pathEl.getPointAtLength(dist);
          dotEl.setAttribute('cx', String(pt.x));
          dotEl.setAttribute('cy', String(pt.y));
        }
      }
      if (alive.length !== particles.length) {
        setParticles(alive);
      }
      if (alive.length > 0) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [particles]);

  const scheduleSaveLayout = useCallback(
    (nextPos: Record<string, Pt>) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const payload = Object.entries(nextPos).map(([nodeKey, pt]) => ({
          nodeKey,
          x: Math.round(pt.x),
          y: Math.round(pt.y),
        }));
        crmApi.saveWarehouseLayout(token, payload).catch(() => {});
      }, 600);
    },
    [token]
  );

  const fitView = useCallback(
    (targetHubId?: string) => {
      if (!data || !viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const keys = Object.keys(positions).filter((k) => {
        if (!targetHubId) return !k.startsWith('note:');
        if (k === `hub:${targetHubId}`) return true;
        if (k.startsWith('wh:')) {
          const whId = k.slice(3);
          return data.warehouses.some((w) => w.id === whId && w.hubId === targetHubId);
        }
        return false;
      });
      if (keys.length === 0) return;

      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const k of keys) {
        const p = positions[k];
        if (!p) continue;
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x + 260);
        maxY = Math.max(maxY, p.y + 150);
      }
      const w = Math.max(320, maxX - minX + 120);
      const h = Math.max(240, maxY - minY + 140);
      const nextZoom = Math.min(1.1, Math.max(0.45, Math.min(rect.width / w, rect.height / h)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setZoom(Number(nextZoom.toFixed(2)));
      setPan({
        x: rect.width / 2 - cx * nextZoom,
        y: rect.height / 2 - cy * nextZoom + 18,
      });
    },
    [data, positions]
  );

  useEffect(() => {
    if (data && Object.keys(positions).length > 0 && loading === false) {
      fitView(focusedHubId || undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, focusedHubId]);

  const handleResetLayout = () => {
    if (!data) return;
    const fresh = computeTreeLayout(data.hubs, data.warehouses, data.notes);
    setPositions(fresh);
    scheduleSaveLayout(fresh);
    setTimeout(() => fitView(focusedHubId || undefined), 20);
    onNotify('Canvas layout reset to balanced tree', 'info');
  };

  const clientToWorld = (clientX: number, clientY: number): Pt => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const onCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.canvasBg) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      type: 'pan',
      startClient: { x: e.clientX, y: e.clientY },
      startVal: { ...pan },
      moved: false,
    };
  };

  const onNodePointerDown = (e: React.PointerEvent<HTMLDivElement>, nodeKey: string) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, [data-port]')) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const curr = positions[nodeKey] || { x: 0, y: 0 };
    dragStateRef.current = {
      type: 'node',
      nodeKey,
      startClient: { x: e.clientX, y: e.clientY },
      startVal: { ...curr },
      moved: false,
    };
  };

  const onPortPointerDown = (e: React.PointerEvent<HTMLDivElement>, wh: WarehouseNode) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const whPos = positions[`wh:${wh.id}`] || { x: 0, y: 0 };
    const startPt = { x: whPos.x + CARD_W.wh / 2, y: whPos.y };
    dragStateRef.current = {
      type: 'port',
      wh,
      startClient: { x: e.clientX, y: e.clientY },
      startVal: startPt,
      moved: false,
    };
    setPortDrag({ wh, startPt, currWorld: startPt, hoverHubId: null });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.type) return;
    const dx = e.clientX - st.startClient.x;
    const dy = e.clientY - st.startClient.y;
    if (Math.hypot(dx, dy) > 4) st.moved = true;

    if (st.type === 'pan') {
      setPan({ x: st.startVal.x + dx, y: st.startVal.y + dy });
    } else if (st.type === 'node' && st.nodeKey) {
      const nextPt = { x: st.startVal.x + dx / zoom, y: st.startVal.y + dy / zoom };
      setPositions((prev) => ({ ...prev, [st.nodeKey!]: nextPt }));
    } else if (st.type === 'port' && st.wh && data) {
      const world = clientToWorld(e.clientX, e.clientY);
      let hoverHubId: string | null = null;
      for (const h of data.hubs) {
        if (h.hubId === st.wh.hubId) continue;
        const hp = positions[`hub:${h.hubId}`];
        if (!hp) continue;
        if (
          world.x >= hp.x - 16 &&
          world.x <= hp.x + CARD_W.hub + 16 &&
          world.y >= hp.y - 16 &&
          world.y <= hp.y + CARD_H.hub + 16
        ) {
          hoverHubId = h.hubId;
          break;
        }
      }
      setPortDrag({ wh: st.wh, startPt: st.startVal, currWorld: world, hoverHubId });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.type) return;

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (st.type === 'node' && st.moved) {
      scheduleSaveLayout(positions);
    } else if (st.type === 'node' && !st.moved && st.nodeKey?.startsWith('wh:')) {
      setSelectedWhId(st.nodeKey.slice(3));
    } else if (st.type === 'port' && portDrag) {
      if (portDrag.hoverHubId && data) {
        const wh = portDrag.wh;
        const targetHub = data.hubs.find((h) => h.hubId === portDrag.hoverHubId);
        if (targetHub) {
          if (wh.isPrimary) {
            onNotify(`${wh.code} is the hub's primary warehouse and cannot be reassigned.`, 'warning');
          } else if (wh.skuCount > 0) {
            onNotify(
              `${wh.code} holds ${wh.skuCount} SKU(s). Empty it first via Split/Move or Inventory & Transfers.`,
              'warning'
            );
          } else {
            setPendingReassign({ wh, targetHub });
          }
        }
      }
      setPortDrag(null);
    }

    dragStateRef.current = { type: null, startClient: { x: 0, y: 0 }, startVal: { x: 0, y: 0 }, moved: false };
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    const nextZoom = Math.min(1.6, Math.max(0.4, Number((zoom * factor).toFixed(2))));
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) {
      setZoom(nextZoom);
      return;
    }
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = (mx - pan.x) / zoom;
    const wy = (my - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({ x: mx - wx * nextZoom, y: my - wy * nextZoom });
  };

  const handleAddNote = async () => {
    try {
      const res = await crmApi.createCanvasNote(token, {
        hubId: focusedHubId || null,
        text: 'Warehouse operational note...',
        colorTone: 'ochre',
      });
      setData((prev) => (prev ? { ...prev, notes: [res.note, ...prev.notes] } : prev));
      setPositions((prev) => ({
        ...prev,
        [`note:${res.note.id}`]: { x: 380, y: 40 },
      }));
    } catch (err: any) {
      onNotify(err?.message || 'Failed to add sticky note', 'error');
    }
  };

  const handleConfirmReassign = async () => {
    if (!pendingReassign) return;
    const { wh, targetHub } = pendingReassign;
    try {
      await crmApi.reassignWarehouseHub(token, wh.id, {
        targetHubId: targetHub.hubId,
        idempotencyKey: `drop_${wh.id}_${targetHub.hubId}_${Date.now()}`,
      });
      setPendingReassign(null);
      onNotify(`Reassigned empty ${wh.code} to ${targetHub.name} (${targetHub.code})`, 'success');
      void loadMap();
    } catch (err: any) {
      setPendingReassign(null);
      onNotify(err?.message || 'Failed to reassign warehouse', 'error');
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const matchingWhIds = useMemo(() => {
    if (!q || !data) return null;
    const set = new Set<string>();
    for (const w of data.warehouses) {
      if (w.code.toLowerCase().includes(q) || w.name.toLowerCase().includes(q)) {
        set.add(w.id);
      }
    }
    for (const f of data.recentFlows) {
      if (f.sku.toLowerCase().includes(q) || f.productName.toLowerCase().includes(q)) {
        set.add(f.warehouseId);
      }
    }
    return set;
  }, [q, data]);

  if (loading && !data) {
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--pos-muted)' }}>Loading Warehouse Map...</div>;
  }

  const hubs = data?.hubs ?? [];
  const warehouses = data?.warehouses ?? [];
  const notes = data?.notes ?? [];
  const rootPos = positions['super_admin'] || { x: -CARD_W.root / 2, y: 40 };

  return (
    <div className="wm-page">
      <div
        ref={viewportRef}
        className="wm-viewport"
        data-canvas-bg="true"
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onWheel={handleWheel}
        style={{
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
        }}
      >
        <WarehouseCanvasToolbar
          hubs={hubs}
          focusedHubId={focusedHubId}
          onFocusHub={(id) => {
            setFocusedHubId(id);
            fitView(id || undefined);
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onOpenAddWarehouse={() => setShowAddWh(true)}
          onAddNote={() => void handleAddNote()}
          onResetLayout={handleResetLayout}
          showFlowPanel={showFlowPanel}
          onToggleFlowPanel={() => setShowFlowPanel((v) => !v)}
          previewFlow={previewFlow}
          onTogglePreviewFlow={() => setPreviewFlow((v) => !v)}
          recentFlows={data?.recentFlows ?? []}
          sseConnected={sseConnected}
        />

        <div
          className="wm-world"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* SVG Connectors + Flow Particles */}
          <svg className="wm-svg-layer" width="1" height="1" style={{ overflow: 'visible' }}>
            <defs>
              <marker id="wm-arrow-bi" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 2 L 8 5 L 0 8 z" fill="var(--pos-steel)" />
              </marker>
            </defs>

            {hubs.map((h) => {
              const hp = positions[`hub:${h.hubId}`];
              if (!hp) return null;
              const start = { x: rootPos.x + CARD_W.root / 2, y: rootPos.y + CARD_H.root };
              const end = { x: hp.x + CARD_W.hub / 2, y: hp.y };
              const d = bezierPath(start, end);
              return (
                <path
                  key={`root-${h.hubId}`}
                  d={d}
                  fill="none"
                  stroke="var(--pos-steel)"
                  strokeWidth={2}
                  strokeOpacity={0.5}
                />
              );
            })}

            {warehouses.map((w) => {
              const hp = positions[`hub:${w.hubId}`];
              const wp = positions[`wh:${w.id}`];
              if (!hp || !wp) return null;
              const key = `hub:${w.hubId}->wh:${w.id}`;
              const start = { x: hp.x + CARD_W.hub / 2, y: hp.y + CARD_H.hub };
              const end = { x: wp.x + CARD_W.wh / 2, y: wp.y };
              const d = bezierPath(start, end);
              return (
                <path
                  key={key}
                  ref={(el) => {
                    pathRefs.current[key] = el;
                  }}
                  d={d}
                  fill="none"
                  stroke={w.skuCount === 0 ? 'var(--pos-muted)' : 'var(--pos-steel)'}
                  strokeWidth={2}
                  strokeDasharray={w.skuCount === 0 ? '6 5' : undefined}
                  strokeOpacity={0.65}
                  markerEnd="url(#wm-arrow-bi)"
                />
              );
            })}

            {portDrag && (
              <path
                d={bezierPath(portDrag.startPt, portDrag.currWorld)}
                fill="none"
                stroke={!portDrag.wh.isPrimary && portDrag.wh.skuCount === 0 ? '#5D7260' : '#B44332'}
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}

            {particles.map((p) => (
              <circle
                key={p.id}
                ref={(el) => {
                  particleDotRefs.current[p.id] = el;
                }}
                r={5.5}
                fill={p.color}
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
            ))}
          </svg>

          {/* Super Admin Root Card */}
          <div
            className="wm-node wm-node-root"
            style={{ left: rootPos.x, top: rootPos.y, width: CARD_W.root }}
            onPointerDown={(e) => onNodePointerDown(e, 'super_admin')}
          >
            <div className="wm-node-root-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <ShieldCheck size={15} />
                <span style={{ fontWeight: 800, fontSize: 12.5 }}>SUPER ADMIN</span>
              </div>
              <span className="wm-live-badge">
                <span className="wm-live-dot" /> Live
              </span>
            </div>
            <div className="wm-node-body">
              <div className="wm-big-val tabular">{formatRupees(data?.summary.globalInventoryValuePaise ?? 0)}</div>
              <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', marginTop: 4 }} className="tabular">
                {data?.summary.totalHubs ?? 0} Hubs · {data?.summary.totalWarehouses ?? 0} Warehouses
              </div>
            </div>
          </div>

          {/* Hub Cards */}
          {hubs.map((h) => {
            const hp = positions[`hub:${h.hubId}`] || { x: 0, y: 230 };
            const isTarget = portDrag?.hoverHubId === h.hubId;
            const isValidTarget = isTarget && !portDrag!.wh.isPrimary && portDrag!.wh.skuCount === 0;
            const isBlockedTarget = isTarget && (portDrag!.wh.isPrimary || portDrag!.wh.skuCount > 0);
            const dimmed = Boolean(focusedHubId && focusedHubId !== h.hubId);

            return (
              <div
                key={h.hubId}
                className={`wm-node wm-node-hub ${isValidTarget ? 'wm-target-valid' : ''} ${isBlockedTarget ? 'wm-target-blocked' : ''}`}
                style={{ left: hp.x, top: hp.y, width: CARD_W.hub, opacity: dimmed ? 0.35 : 1 }}
                onPointerDown={(e) => onNodePointerDown(e, `hub:${h.hubId}`)}
              >
                <div className="wm-node-hub-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Building2 size={14} style={{ color: 'var(--pos-steel)', flexShrink: 0 }} />
                    <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.name}
                    </strong>
                  </div>
                  <span className="mono wm-code-pill">{h.code}</span>
                </div>
                <div className="wm-node-body" style={{ display: 'grid', gap: 4 }}>
                  <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                    Hub Admin: <strong style={{ color: 'var(--pos-charcoal)' }}>{h.adminName || 'Unassigned'}</strong>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }} className="tabular">
                    Staff: <strong style={{ color: 'var(--pos-charcoal)' }}>{h.activeStaffCount} active</strong> · {h.warehouseCount} shed(s)
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <span className="tabular" style={{ fontWeight: 800, fontSize: 13, color: 'var(--pos-navy)' }}>
                      {formatRupees(h.hubInventoryValuePaise)}
                    </span>
                    <span className={`pill ${h.unallocatedSkuCount === 0 ? 'badge-active' : 'badge-preparing'}`} style={{ fontSize: 10 }}>
                      {h.unallocatedSkuCount === 0 ? 'Synced' : `Unallocated: ${h.unallocatedSkuCount}`}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Warehouse / Shed Cards */}
          {warehouses.map((w) => {
            const wp = positions[`wh:${w.id}`] || { x: 0, y: 445 };
            const isEmpty = w.skuCount === 0 && !w.isPrimary;
            const dimmed =
              (focusedHubId && focusedHubId !== w.hubId) ||
              (matchingWhIds !== null && !matchingWhIds.has(w.id));
            const matched = matchingWhIds !== null && matchingWhIds.has(w.id);

            return (
              <div
                key={w.id}
                className={`wm-node wm-node-wh ${matched ? 'wm-node-match' : ''}`}
                style={{ left: wp.x, top: wp.y, width: CARD_W.wh, opacity: dimmed ? 0.32 : 1 }}
                onPointerDown={(e) => onNodePointerDown(e, `wh:${w.id}`)}
              >
                <div
                  data-port="true"
                  className={`wm-port-handle ${isEmpty ? 'wm-port-movable' : ''}`}
                  title={
                    w.isPrimary
                      ? 'Primary shed (locked to hub)'
                      : w.skuCount > 0
                      ? 'Empty shed first to drag-reassign hub'
                      : 'Drag onto another hub to reassign'
                  }
                  onPointerDown={(e) => onPortPointerDown(e, w)}
                />

                <div className="wm-node-wh-head">
                  <span className="mono wm-code-pill">{w.code}</span>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    {isEmpty && <span className="pill badge-packed" style={{ fontSize: 10 }}>Empty</span>}
                    {w.isPrimary && <span className="pill badge-active" style={{ fontSize: 10 }}>Primary</span>}
                  </div>
                </div>

                <div className="wm-node-body" style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Warehouse size={13} style={{ color: 'var(--pos-steel)', flexShrink: 0 }} />
                    <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {w.name}
                    </strong>
                  </div>
                  {w.spaceTag && (
                    <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{w.spaceTag}</div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <span className="tabular" style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                      {w.skuCount} SKUs
                    </span>
                    <span className="tabular" style={{ fontWeight: 800, fontSize: 12.5 }}>
                      {formatRupees(w.totalValuePaise)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Sticky Notes */}
          {notes.map((n) => {
            const np = positions[`note:${n.id}`] || { x: 420, y: 40 };
            return (
              <div
                key={n.id}
                className={`wm-node wm-note wm-note-${n.colorTone}`}
                style={{ left: np.x, top: np.y, width: CARD_W.note }}
                onPointerDown={(e) => onNodePointerDown(e, `note:${n.id}`)}
              >
                <div className="wm-note-head">
                  <div style={{ display: 'flex', gap: 4 }}>
                    {(['ochre', 'sage', 'steel', 'sand'] as CanvasNoteTone[]).map((tone) => (
                      <button
                        key={tone}
                        type="button"
                        className={`wm-color-dot wm-dot-${tone} ${n.colorTone === tone ? 'active' : ''}`}
                        onClick={() => {
                          crmApi.updateCanvasNote(token, n.id, { colorTone: tone }).then((res) => {
                            setData((prev) =>
                              prev ? { ...prev, notes: prev.notes.map((x) => (x.id === n.id ? res.note : x)) } : prev
                            );
                          });
                        }}
                        title={tone}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="wm-note-del"
                    onClick={() => {
                      crmApi.deleteCanvasNote(token, n.id).then(() => {
                        setData((prev) =>
                          prev ? { ...prev, notes: prev.notes.filter((x) => x.id !== n.id) } : prev
                        );
                      });
                    }}
                    title="Delete note"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <textarea
                  className="wm-note-textarea"
                  defaultValue={n.text}
                  rows={3}
                  onBlur={(e) => {
                    const nextText = e.target.value;
                    if (nextText !== n.text) {
                      crmApi.updateCanvasNote(token, n.id, { text: nextText }).catch(() => {});
                    }
                  }}
                />
              </div>
            );
          })}
        </div>

        {/* Bottom-left Zoom Cluster */}
        <div className="wm-zoom-cluster">
          <button type="button" className="wm-zoom-btn" onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}>
            <Minus size={13} />
          </button>
          <span className="tabular wm-zoom-label">{Math.round(zoom * 100)}%</span>
          <button type="button" className="wm-zoom-btn" onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}>
            <Plus size={13} />
          </button>
          <button type="button" className="wm-fit-btn" onClick={() => fitView(focusedHubId || undefined)}>
            <Maximize2 size={12} />
            <span>Fit View</span>
          </button>
        </div>

        {/* Legend Strip */}
        <div className="wm-legend-strip">
          Drag node to move · Drag empty shed&apos;s top port to reassign hub · Scroll to zoom
        </div>
      </div>

      {selectedWhId && (
        <WarehouseDetailModal
          open={true}
          token={token}
          warehouseId={selectedWhId}
          hubs={hubs}
          onClose={() => setSelectedWhId(null)}
          onMutated={(msg) => {
            if (msg) onNotify(msg, 'success');
            void loadMap();
          }}
          onError={(msg) => onNotify(msg, 'error')}
        />
      )}

      {showAddWh && (
        <AddWarehouseModal
          open={showAddWh}
          token={token}
          hubs={hubs}
          warehouses={warehouses}
          defaultHubId={focusedHubId || undefined}
          onClose={() => setShowAddWh(false)}
          onCreated={(wh) => {
            onNotify(`Created ${wh.code} — ${wh.name}`, 'success');
            const hp = positions[`hub:${wh.hubId}`] || { x: 0, y: 230 };
            const siblings = warehouses.filter((x) => x.hubId === wh.hubId).length;
            const nextPos = {
              ...positions,
              [`wh:${wh.id}`]: { x: hp.x + siblings * 250 - 110, y: hp.y + 215 },
            };
            setPositions(nextPos);
            scheduleSaveLayout(nextPos);
            void loadMap();
          }}
          onError={(msg) => onNotify(msg, 'error')}
        />
      )}

      {pendingReassign && (
        <ModalCard
          open={true}
          onClose={() => setPendingReassign(null)}
          size="sm"
          title="Reassign Empty Warehouse"
          subtitle={`Reassign ${pendingReassign.wh.code} (${pendingReassign.wh.name}) to ${pendingReassign.targetHub.name} (${pendingReassign.targetHub.code})?`}
          footerRight={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-outline" onClick={() => setPendingReassign(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void handleConfirmReassign()}>
                Confirm Reassign
              </button>
            </div>
          }
        >
          <p style={{ fontSize: 13, margin: 0, color: 'var(--pos-charcoal)' }}>
            This empty shed will be linked to <strong>{pendingReassign.targetHub.name}</strong> with zero stock movement.
          </p>
        </ModalCard>
      )}
    </div>
  );
}
