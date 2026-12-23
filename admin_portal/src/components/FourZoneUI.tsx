import React from 'react';
import { Table2 } from 'lucide-react';

export function ZoneHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
}: {
  icon: any;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="zone-header">
      <div className="zone-title-wrap">
        <div className="zone-icon-badge">
          <Icon size={20} />
        </div>
        <div>
          <h1 className="zone-title">{title}</h1>
          <p className="zone-subtitle">{subtitle}</p>
        </div>
      </div>
      {actions && <div className="zone-actions">{actions}</div>}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  icon: Icon,
  sublabel,
  actionLabel,
  onAction,
  valueColor,
}: {
  label: string;
  value: string | number;
  icon: any;
  sublabel?: string;
  actionLabel?: string;
  onAction?: () => void;
  valueColor?: string;
}) {
  return (
    <div className="kpi-card">
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        <div className="kpi-icon-pill">
          <Icon size={16} />
        </div>
      </div>
      <div className="kpi-val" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </div>
      {sublabel && <div className="kpi-sub">{sublabel}</div>}
      {actionLabel && onAction && (
        <button type="button" className="kpi-link" onClick={onAction}>
          {actionLabel} →
        </button>
      )}
    </div>
  );
}

export function LedgerCard({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div className="ledger-card">
      <div className="ledger-header">
        <div className="ledger-title-wrap">
          <Table2 size={17} />
          <span>{title}</span>
        </div>
        <span className="record-pill">{count} Records</span>
      </div>
      {children}
    </div>
  );
}
