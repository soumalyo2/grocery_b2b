import { Activity, Plus, RotateCcw, Search, StickyNote } from 'lucide-react';
import type { HubCanvasSummary, WarehouseLedgerEntry } from '../../../../shared/types/warehouseMap';

interface Props {
  hubs: HubCanvasSummary[];
  focusedHubId: string;
  onFocusHub: (hubId: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenAddWarehouse: () => void;
  onAddNote: () => void;
  onResetLayout: () => void;
  showFlowPanel: boolean;
  onToggleFlowPanel: () => void;
  previewFlow: boolean;
  onTogglePreviewFlow: () => void;
  recentFlows: WarehouseLedgerEntry[];
  sseConnected: boolean;
}

export function WarehouseCanvasToolbar({
  hubs,
  focusedHubId,
  onFocusHub,
  searchQuery,
  onSearchChange,
  onOpenAddWarehouse,
  onAddNote,
  onResetLayout,
  showFlowPanel,
  onToggleFlowPanel,
  previewFlow,
  onTogglePreviewFlow,
  recentFlows,
  sseConnected,
}: Props) {
  return (
    <div className="wm-toolbar-wrap">
      <div className="wm-toolbar">
        <div className="wm-hub-pills">
          <button
            type="button"
            className={`period-pill ${focusedHubId === '' ? 'active' : ''}`}
            onClick={() => onFocusHub('')}
          >
            All Hubs
          </button>
          {hubs.map((h) => (
            <button
              key={h.hubId}
              type="button"
              className={`period-pill ${focusedHubId === h.hubId ? 'active' : ''}`}
              onClick={() => onFocusHub(h.hubId)}
            >
              {h.code}
            </button>
          ))}
        </div>

        <div className="wm-search-box">
          <Search size={13} style={{ color: 'var(--pos-muted)', flexShrink: 0 }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search SKU or shed..."
            className="wm-search-input"
          />
        </div>

        <div className="wm-actions">
          <button type="button" className="btn btn-primary" style={{ padding: '6px 11px', fontSize: 12 }} onClick={onOpenAddWarehouse}>
            <Plus size={13} />
            <span>Add Warehouse</span>
          </button>
          <button type="button" className="btn btn-outline" style={{ padding: '6px 10px', fontSize: 12 }} onClick={onAddNote}>
            <StickyNote size={13} />
            <span>Note</span>
          </button>
          <button type="button" className="btn btn-outline" style={{ padding: '6px 10px', fontSize: 12 }} onClick={onResetLayout}>
            <RotateCcw size={13} />
            <span>Reset Layout</span>
          </button>
          <button
            type="button"
            className={`btn btn-outline ${showFlowPanel ? 'wm-btn-active' : ''}`}
            style={{ padding: '6px 10px', fontSize: 12 }}
            onClick={onToggleFlowPanel}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 99,
                background: sseConnected ? 'var(--pos-sage)' : 'var(--pos-ochre)',
                display: 'inline-block',
              }}
            />
            <Activity size={13} />
            <span>Live Flow</span>
          </button>
        </div>
      </div>

      {showFlowPanel && (
        <div className="wm-flow-popover">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ fontSize: 12, color: 'var(--pos-charcoal)' }}>Recent Stock Flows</strong>
            <button
              type="button"
              className={`period-pill ${previewFlow ? 'active' : ''}`}
              style={{ fontSize: 10.5, padding: '3px 8px' }}
              onClick={onTogglePreviewFlow}
            >
              {previewFlow ? 'Previewing Flow' : 'Preview Flow'}
            </button>
          </div>
          {recentFlows.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>No warehouse movements recorded yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              {recentFlows.slice(0, 5).map((f) => (
                <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11.5 }}>
                  <span style={{ color: 'var(--pos-charcoal)', fontWeight: 600 }}>
                    <span className="mono">{f.sku}</span> · {f.eventType.replace(/_/g, ' ')}
                  </span>
                  <span
                    className="tabular"
                    style={{
                      fontWeight: 700,
                      color: f.qtyDeltaMilli >= 0 ? 'var(--pos-sage)' : 'var(--pos-due)',
                    }}
                  >
                    {f.qtyDeltaMilli >= 0 ? '+' : ''}
                    {(f.qtyDeltaMilli / 1000).toFixed(f.isLoose ? 3 : 0)} {f.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
