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
  onClick,
  active = false,
  valueColor,
}: {
  label: string;
  value: string | number;
  icon: any;
  sublabel?: string;
  actionLabel?: string;
  onClick?: () => void;
  active?: boolean;
  valueColor?: string;
}) {
  return (
    <button
      type="button"
      className={`kpi-card ${active ? 'kpi-card-active' : ''}`}
      onClick={onClick}
    >
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        <div className="kpi-icon-pill">
          <Icon size={15} />
        </div>
      </div>
      <div className="kpi-val" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </div>
      {sublabel && <div className="kpi-sub">{sublabel}</div>}
      {actionLabel && (
        <div className="kpi-link">
          {actionLabel.includes('→') ? actionLabel : `${actionLabel} →`}
        </div>
      )}
    </button>
  );
}

export type DatePeriod = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH';

export function QuickPeriodPills({
  value,
  onChange,
}: {
  value: DatePeriod;
  onChange: (p: DatePeriod) => void;
}) {
  const options: { id: DatePeriod; label: string }[] = [
    { id: 'ALL', label: 'All Time' },
    { id: 'TODAY', label: 'Today' },
    { id: 'WEEK', label: 'This Week' },
    { id: 'MONTH', label: 'This Month' },
  ];
  return (
    <div className="period-pills">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className={`period-pill ${value === o.id ? 'active' : ''}`}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LedgerCard({
  title,
  count,
  extraRight,
  children,
}: {
  title: string;
  count: number;
  extraRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="ledger-card">
      <div className="ledger-header">
        <div className="ledger-title-wrap">
          <Table2 size={17} />
          <span>{title}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {extraRight}
          <span className="record-pill">{count} Records</span>
        </div>
      </div>
      {children}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div style={{ padding: 16, display: 'grid', gap: 10 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-line" style={{ width: `${92 - i * 8}%` }} />
      ))}
    </div>
  );
}

export function filterByPeriod(dateStr: string, period: DatePeriod): boolean {
  if (period === 'ALL') return true;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return true;
  const now = new Date();
  if (period === 'TODAY') return d.toDateString() === now.toDateString();
  const diffDays = (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
  if (period === 'WEEK') return diffDays <= 7;
  return diffDays <= 31;
}
