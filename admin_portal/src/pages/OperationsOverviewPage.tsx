import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, ClipboardCheck, Truck, Users } from 'lucide-react';
import { adminApi } from '../services/api';

export function OperationsOverviewPage({
  token,
  refreshSignal,
  onOpenReceiving,
  onOpenStaff,
  onOpenInventory,
}: {
  token: string;
  refreshSignal: number;
  onOpenReceiving: (allocationId?: string) => void;
  onOpenStaff: () => void;
  onOpenInventory: () => void;
}) {
  const [data, setData] = useState<{ kpis: any; priorityQueue: any[] }>({
    kpis: { incomingToday: 0, awaitingVerification: 0, openDiscrepancies: 0, activeStaff: 0 },
    priorityQueue: [],
  });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getHubDashboard(token);
      setData(res);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const kpis = [
    {
      label: 'Incoming Today',
      value: data.kpis.incomingToday,
      icon: <Truck size={18} />,
      color: '#1A2E40',
      onClick: () => onOpenReceiving(),
    },
    {
      label: 'Counts Awaiting Verification',
      value: data.kpis.awaitingVerification,
      icon: <ClipboardCheck size={18} />,
      color: '#C89241',
      onClick: () => onOpenReceiving(),
    },
    {
      label: 'Open Discrepancies',
      value: data.kpis.openDiscrepancies,
      icon: <AlertTriangle size={18} />,
      color: '#B44332',
      onClick: () => onOpenReceiving(),
    },
    {
      label: 'Active Staff',
      value: data.kpis.activeStaff,
      icon: <Users size={18} />,
      color: '#5D7260',
      onClick: () => onOpenStaff(),
    },
  ];

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        {kpis.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={k.onClick}
            className="card"
            style={{
              padding: '16px 18px',
              textAlign: 'left',
              cursor: 'pointer',
              display: 'grid',
              gap: 8,
              borderLeft: `4px solid ${k.color}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: 'var(--pos-muted)', fontSize: 12, fontWeight: 700 }}>
              <span>{k.label}</span>
              <span style={{ color: k.color }}>{k.icon}</span>
            </div>
            <div style={{ fontSize: 24, fontWeight: 800, color: k.color, fontVariantNumeric: 'tabular-nums' }}>
              {loading ? '—' : k.value}
            </div>
          </button>
        ))}
      </div>

      <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Priority Actions Queue</h3>
            <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
              Immediate hub receiving, staff assignment, and quarantine actions
            </div>
          </div>
        </div>

        {data.priorityQueue.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--pos-muted)', fontSize: 13 }}>
            All incoming deliveries, counts, and quarantine items are up to date.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {data.priorityQueue.map((item, idx) => (
              <div
                key={`${item.kind}-${item.allocationId || item.sku}-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '11px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--pos-border)',
                  background: 'var(--pos-bg)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{item.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--pos-muted)', marginTop: 2 }}>{item.subtitle}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
                  onClick={() => {
                    if (item.kind === 'QUARANTINE_PENDING') onOpenInventory();
                    else onOpenReceiving(item.allocationId);
                  }}
                >
                  Open <ArrowRight size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
