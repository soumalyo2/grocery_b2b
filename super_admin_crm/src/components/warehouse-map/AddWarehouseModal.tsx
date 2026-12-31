import { useMemo, useState } from 'react';
import { Warehouse } from 'lucide-react';
import { ModalCard } from '../ModalCard';
import { crmApi } from '../../services/api';
import type { HubCanvasSummary, WarehouseNode } from '../../../../shared/types/warehouseMap';

interface Props {
  open: boolean;
  token: string;
  hubs: HubCanvasSummary[];
  warehouses: WarehouseNode[];
  defaultHubId?: string;
  onClose: () => void;
  onCreated: (wh: WarehouseNode) => void;
  onError: (msg: string) => void;
}

export function AddWarehouseModal({
  open,
  token,
  hubs,
  warehouses,
  defaultHubId,
  onClose,
  onCreated,
  onError,
}: Props) {
  const [hubId, setHubId] = useState(defaultHubId || hubs[0]?.hubId || '');
  const [name, setName] = useState('');
  const [spaceTag, setSpaceTag] = useState('~0% · New');
  const [spaceNotes, setSpaceNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedHub = hubs.find((h) => h.hubId === hubId) || hubs[0];

  const previewCode = useMemo(() => {
    if (!selectedHub) return 'WH-HUB-02';
    const prefix = `WH-${selectedHub.code.toUpperCase()}-`;
    let maxSeq = 0;
    for (const w of warehouses) {
      if (w.code.startsWith(prefix)) {
        const m = w.code.match(/-(\d+)$/);
        if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(2, '0')}`;
  }, [selectedHub, warehouses]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hubId || !name.trim()) {
      onError('Hub and Warehouse Name are required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await crmApi.createWarehouse(token, {
        hubId,
        name: name.trim(),
        spaceTag: spaceTag.trim() || null,
        spaceNotes: spaceNotes.trim() || null,
      });
      onCreated(res.warehouse);
      setName('');
      setSpaceNotes('');
      onClose();
    } catch (err: any) {
      onError(err?.message || 'Failed to create warehouse');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalCard
      open={open}
      onClose={onClose}
      size="sm"
      icon={<Warehouse size={20} />}
      title="Add Warehouse Shed"
      subtitle="Create a sub-warehouse under an active hub"
      code={previewCode}
      footerRight={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="add-wh-form" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Creating...' : 'Create Warehouse'}
          </button>
        </div>
      }
    >
      <form id="add-wh-form" onSubmit={handleSubmit} className="modal-section-card" style={{ display: 'grid', gap: 12 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
            Parent Hub *
          </label>
          <select className="select" value={hubId} onChange={(e) => setHubId(e.target.value)} required>
            {hubs.map((h) => (
              <option key={h.hubId} value={h.hubId}>
                {h.name} ({h.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
            Warehouse / Shed Name *
          </label>
          <input
            className="input"
            placeholder="e.g. Howrah Oil & Bay B"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
            Space / Utilization Tag
          </label>
          <input
            className="input"
            placeholder="e.g. ~0% · New, Bay A, Cold Rack"
            value={spaceTag}
            onChange={(e) => setSpaceTag(e.target.value)}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
            Space Notes (Optional)
          </label>
          <textarea
            className="input"
            rows={2}
            placeholder="Capacity, rack layout, or handling notes..."
            value={spaceNotes}
            onChange={(e) => setSpaceNotes(e.target.value)}
          />
        </div>
      </form>
    </ModalCard>
  );
}
