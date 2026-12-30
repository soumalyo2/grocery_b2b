import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowDownUp,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  History,
  MoreHorizontal,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { adminApi, exportRowsToCsv, formatRupees } from '../services/api';
import { GodownAddProductDrawer } from '../components/GodownAddProductDrawer';
import {
  BreakOpenPackModal,
  ClearWholeTableModal,
  ProductStockDetailModal,
  ReceiveStockModal,
  ReservationsPopoverModal,
} from '../components/InventoryActionModals';
import { InventoryImportModal } from '../components/InventoryImportModal';
import { ModalCard } from '../components/ModalCard';
import { formatUnitQty } from '../utils/unitFormat';

type SortKey = 'default' | 'name' | 'rate' | 'available' | 'reserved' | 'sku';

function formatIstTimestamp(raw: string | null | undefined): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? (raw.endsWith('Z') || raw.includes('+') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function InventoryPage({
  token,
  location,
  userRole,
  refreshSignal,
  onDataChanged,
}: {
  token: string;
  location: { id: string; name: string; code: string } | null;
  userRole?: string;
  refreshSignal: number;
  onDataChanged: () => void;
}) {
  const isSuperAdmin = userRole === 'SUPER_ADMIN';

  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [items, setItems] = useState<any[]>([]);
  const [allItemsUnfiltered, setAllItemsUnfiltered] = useState<any[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Filters, sorting & pagination
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'low' | 'out'>('all');
  const [batchFilter, setBatchFilter] = useState<string>('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('default');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [summaryCounts, setSummaryCounts] = useState({ total: 0, low: 0, out: 0 });

  // Movement tab filters
  const [movementSkuFilter, setMovementSkuFilter] = useState('');
  const [movementRefFilter, setMovementRefFilter] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState('');

  // Inline rate editor
  const [editingRateSku, setEditingRateSku] = useState<string | null>(null);
  const [editingRateValue, setEditingRateValue] = useState('');
  const [savingRateSku, setSavingRateSku] = useState<string | null>(null);

  // Dropdown menus
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<{
    item: any;
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [clearAllMode, setClearAllMode] = useState<'stock_only' | 'archive_products' | null>(null);
  const [detailModal, setDetailModal] = useState<{ item: any; editMode: boolean } | null>(null);
  const [breakPackItem, setBreakPackItem] = useState<any | null>(null);
  const [reservationsModalItem, setReservationsModalItem] = useState<any | null>(null);
  const [quarantineItem, setQuarantineItem] = useState<any | null>(null);
  const [quarQty, setQuarQty] = useState('');
  const [quarReason, setQuarReason] = useState('Returned to supplier');
  const [quarRefDoc, setQuarRefDoc] = useState('');
  const [quarSubmitting, setQuarSubmitting] = useState(false);

  const exportRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ type, msg });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Close menus on outside click, Escape, or scroll
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
        setActionsMenuOpen(false);
        setRowMenu(null);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
      if (actionsRef.current && !actionsRef.current.contains(e.target as Node)) {
        setActionsMenuOpen(false);
      }
      const target = e.target as HTMLElement;
      if (!target.closest('[data-row-overflow-menu="true"]') && !target.closest('[data-row-overflow-btn="true"]')) {
        setRowMenu(null);
      }
    };
    const onScroll = () => setRowMenu(null);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  const godownId = location?.id || '';

  // Reset to page 1 when filters, sorting, page size, or hub changes
  useEffect(() => {
    setPage(1);
  }, [godownId, search, categoryFilter, statusFilter, sortBy, sortOrder, batchFilter, includeArchived, pageSize]);

  const loadStock = useCallback(async () => {
    if (!godownId) return;
    setLoading(true);
    try {
      const [filteredRes, baseRes] = await Promise.all([
        adminApi.getInventoryV2(token, {
          godownId,
          search: search.trim() || undefined,
          category: categoryFilter || undefined,
          status: statusFilter,
          sort: sortBy === 'default' ? undefined : sortBy,
          order: sortBy === 'default' ? undefined : sortOrder,
          batchId: batchFilter || undefined,
          includeArchived,
          page,
          limit: pageSize,
        }),
        adminApi.getInventoryV2(token, { godownId, includeArchived: false }),
      ]);
      setItems(filteredRes.items || []);
      setTotalFiltered(filteredRes.total ?? (filteredRes.items || []).length);
      setSummaryCounts({
        total: filteredRes.total_active_skus ?? (baseRes.items || []).length,
        low: filteredRes.low_stock_count ?? 0,
        out: filteredRes.out_of_stock_count ?? 0,
      });
      setCategories(filteredRes.categories || baseRes.categories || []);
      setAllItemsUnfiltered(baseRes.items || []);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load inventory', 'err');
    } finally {
      setLoading(false);
    }
  }, [token, godownId, search, categoryFilter, statusFilter, sortBy, sortOrder, batchFilter, includeArchived, page, pageSize, showToast]);

  const loadMovements = useCallback(async () => {
    if (!godownId) return;
    setLoading(true);
    try {
      const res = await adminApi.getInventoryMovements(token, {
        godownId,
        sku: movementSkuFilter || undefined,
        refId: movementRefFilter || undefined,
        type: movementTypeFilter || undefined,
        limit: 200,
      });
      setMovements(res.movements || []);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load stock movements', 'err');
    } finally {
      setLoading(false);
    }
  }, [token, godownId, movementSkuFilter, movementRefFilter, movementTypeFilter, showToast]);

  useEffect(() => {
    if (tab === 'stock') {
      loadStock();
    } else {
      loadMovements();
    }
  }, [tab, refreshSignal, loadStock, loadMovements]);

  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const startRow = totalFiltered === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalFiltered, page * pageSize);

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const start = Math.max(1, page - 2);
    const end = Math.min(totalPages, start + 4);
    const adjustedStart = Math.max(1, end - 4);
    for (let p = adjustedStart; p <= end; p++) pages.push(p);
    return pages;
  }, [page, totalPages]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortOrder('asc');
    }
  };

  const handleSaveInlineRate = async (item: any) => {
    const num = Number(editingRateValue);
    if (!Number.isFinite(num) || num <= 0) {
      showToast('Enter a valid rate greater than ₹0', 'err');
      return;
    }
    setSavingRateSku(item.sku);
    try {
      await adminApi.patchSkuDetails(token, item.sku, godownId, {
        godown_rate: num,
        reason: 'Inline godown rate update',
      });
      setEditingRateSku(null);
      showToast(`Updated rate for ${item.sku} to ₹${num.toFixed(2)}`);
      await loadStock();
      onDataChanged();
    } catch (e: any) {
      showToast(e?.message || 'Failed to update rate', 'err');
    } finally {
      setSavingRateSku(null);
    }
  };

  const handleClearSingleSku = async (item: any) => {
    setRowMenu(null);
    if (!window.confirm(`Clear available stock for ${item.name} (${item.sku}) to 0?`)) return;
    try {
      await adminApi.clearSkuStock(token, item.sku, godownId, {
        reason: 'Cleared / Reset Stock',
        note: 'Cleared from inventory row menu',
      });
      showToast(`Cleared available stock for ${item.sku}`);
      await loadStock();
      onDataChanged();
    } catch (e: any) {
      showToast(e?.message || 'Failed to clear stock', 'err');
    }
  };

  const handleSoftDeleteSku = async (item: any) => {
    setRowMenu(null);
    if (!isSuperAdmin) {
      showToast('Only Super Admin can delete products from godown', 'err');
      return;
    }
    if (!window.confirm(`Archive / delete ${item.name} (${item.sku}) from ${location?.name}?`)) return;
    try {
      await adminApi.deleteSku(token, item.sku, godownId);
      showToast(`Archived ${item.sku} from ${location?.code}`);
      await loadStock();
      onDataChanged();
    } catch (e: any) {
      showToast(e?.message || 'Failed to delete product', 'err');
    }
  };

  const handleRestoreSku = async (item: any) => {
    setRowMenu(null);
    try {
      await adminApi.restoreSku(token, item.sku, godownId);
      showToast(`Restored ${item.sku} to active catalog`);
      await loadStock();
      onDataChanged();
    } catch (e: any) {
      showToast(e?.message || 'Failed to restore product', 'err');
    }
  };

  const handlePrintCountSheet = () => {
    setExportMenuOpen(false);
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      showToast('Allow popups to print count sheet', 'err');
      return;
    }
    const rowsHtml = items
      .map(
        (i, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${i.sku}</strong></td>
        <td>${i.name}</td>
        <td>${i.salesUnit} (${i.unitWeightKg} ${i.baseUnit})</td>
        <td style="text-align:right">${i.availableSalesQty}</td>
        <td style="text-align:right">${i.reservedSalesQty}</td>
        <td style="border-bottom:1px solid #999; width:90px"></td>
      </tr>`
      )
      .join('');
    win.document.write(`<!doctype html>
<html>
<head>
  <title>Count Sheet - ${location?.name || 'Godown'}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #1E1B16; }
    h2 { margin: 0 0 4px; }
    p { margin: 0 0 16px; color: #555; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #ccc; padding: 7px 10px; text-align: left; }
    th { background: #F3EDE4; }
  </style>
</head>
<body>
  <h2>${location?.name || 'Godown'} (${location?.code || ''}) — Physical Stock Count Sheet</h2>
  <p>Printed: ${formatIstTimestamp(new Date().toISOString())} IST • Total SKUs: ${items.length}</p>
  <table>
    <thead>
      <tr>
        <th>#</th><th>SKU</th><th>Product</th><th>Unit</th>
        <th style="text-align:right">System Avail</th>
        <th style="text-align:right">Reserved</th>
        <th>Physical Count</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <script>window.print();</script>
</body>
</html>`);
    win.document.close();
  };

  const handlePrintShelfLabel = (item: any) => {
    setRowMenu(null);
    const win = window.open('', '_blank', 'width=420,height=320');
    if (!win) {
      showToast('Allow popups to print shelf label', 'err');
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <title>Shelf Label - ${item.sku}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 18px; }
    .label { border: 2px solid #1A2E40; border-radius: 8px; padding: 16px; max-width: 340px; }
    .sku { font-size: 12px; font-weight: 700; color: #4B6B88; letter-spacing: 0.05em; }
    .name { font-size: 18px; font-weight: 800; margin: 4px 0 8px; color: #1A2E40; }
    .rate { font-size: 22px; font-weight: 800; color: #2C2E35; }
    .meta { font-size: 12px; color: #555; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="label">
    <div class="sku">${location?.code || ''} • ${item.sku}</div>
    <div class="name">${item.name}</div>
    <div class="rate">${formatRupees(item.ratePaise)} / ${item.salesUnit}</div>
    <div class="meta">${item.unitWeightKg} ${item.baseUnit} per ${item.salesUnit} • ${formatRupees(item.ratePerBaseUnitPaise)}/${item.baseUnit}</div>
  </div>
  <script>window.print();</script>
</body>
</html>`);
    win.document.close();
  };

  const openRowMenu = (e: React.MouseEvent<HTMLButtonElement>, item: any) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuHeight = isSuperAdmin ? 220 : 180;
    const openUp = window.innerHeight - rect.bottom < menuHeight + 16;
    const top = openUp ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6;
    const left = Math.max(12, rect.right - 210);
    setRowMenu((prev) => (prev?.item?.sku === item.sku ? null : { item, top, left, openUp }));
  };

  const hasActiveFilters = Boolean(search.trim() || categoryFilter || statusFilter !== 'all' || batchFilter);

  if (!location) {
    return (
      <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--pos-muted)' }}>
        No active godown selected.
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 22,
            right: 22,
            zIndex: 1200,
            background: toast.type === 'err' ? '#B44332' : '#1A2E40',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            boxShadow: '0 10px 26px rgba(0,0,0,0.2)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: 2 }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header Row: Left Navigation Tabs + Right Actions Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              background: '#F3EDE4',
              border: '1px solid #DFD6C8',
              borderRadius: 10,
              padding: 3,
              gap: 4,
            }}
          >
            <button
              type="button"
              onClick={() => setTab('stock')}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 700,
                background: tab === 'stock' ? '#1A2E40' : 'transparent',
                color: tab === 'stock' ? '#FFFFFF' : '#3A322A',
              }}
            >
              Stock ({summaryCounts.total})
            </button>
            <button
              type="button"
              onClick={() => setTab('movements')}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 700,
                background: tab === 'movements' ? '#1A2E40' : 'transparent',
                color: tab === 'movements' ? '#FFFFFF' : '#3A322A',
              }}
            >
              Stock Movements
            </button>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: '#3A322A',
              background: '#FFFFFF',
              border: '1px solid #E7E1D8',
              padding: '5px 10px',
              borderRadius: 8,
            }}
          >
            Hub: <strong>{location.name}</strong> ({location.code})
          </span>
        </div>

        {/* Right Actions Bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setShowAddModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#1A2E40',
              color: '#FFFFFF',
              borderRadius: 9,
              padding: '8px 13px',
              fontSize: 13,
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <Plus size={15} /> Add Product
          </button>

          <button
            type="button"
            onClick={() => setShowReceiveModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#FFFFFF',
              color: '#1A2E40',
              border: '1px solid #DFD6C8',
              borderRadius: 9,
              padding: '8px 12px',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <PackagePlus size={15} /> Receive Stock
          </button>

          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#FFFFFF',
              color: '#1A2E40',
              border: '1px solid #DFD6C8',
              borderRadius: 9,
              padding: '8px 12px',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Download size={15} /> Import Excel/CSV
          </button>

          {/* Export Dropdown */}
          <div ref={exportRef} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: '#FFFFFF',
                color: '#1A2E40',
                border: '1px solid #DFD6C8',
                borderRadius: 9,
                padding: '8px 12px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Upload size={15} /> Export <ChevronDown size={14} />
            </button>
            {exportMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  width: 210,
                  background: '#FFFFFF',
                  border: '1px solid #E7E1D8',
                  borderRadius: 10,
                  boxShadow: '0 10px 28px rgba(26,46,64,0.14)',
                  zIndex: 50,
                  padding: 6,
                }}
              >
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={() => {
                    setExportMenuOpen(false);
                    adminApi.downloadInventoryExport(token, godownId, 'xlsx');
                  }}
                >
                  <FileSpreadsheet size={14} /> Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={() => {
                    setExportMenuOpen(false);
                    adminApi.downloadInventoryExport(token, godownId, 'csv');
                  }}
                >
                  <Download size={14} /> Export CSV (.csv)
                </button>
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={() => {
                    setExportMenuOpen(false);
                    adminApi.downloadInventoryExport(token, godownId, 'template');
                  }}
                >
                  <FileSpreadsheet size={14} /> Blank Import Template
                </button>
                <div style={{ height: 1, background: '#F0EBE3', margin: '4px 0' }} />
                <button type="button" className="btn-menu-item" onClick={handlePrintCountSheet}>
                  <Printer size={14} /> Print Count Sheet
                </button>
              </div>
            )}
          </div>

          {/* Hub Actions Dropdown (Scoped strictly to current hub) */}
          <div ref={actionsRef} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setActionsMenuOpen((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: '#FFFFFF',
                color: '#3A322A',
                border: '1px solid #DFD6C8',
                borderRadius: 9,
                padding: '8px 12px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <SlidersHorizontal size={14} /> Hub Actions <ChevronDown size={14} />
            </button>
            {actionsMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  width: 245,
                  background: '#FFFFFF',
                  border: '1px solid #E7E1D8',
                  borderRadius: 10,
                  boxShadow: '0 10px 28px rgba(26,46,64,0.14)',
                  zIndex: 50,
                  padding: 6,
                }}
              >
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    setIncludeArchived((v) => !v);
                  }}
                >
                  <ArchiveRestore size={14} /> {includeArchived ? 'Hide Archived SKUs' : 'View / Restore Archived'}
                </button>
                <div style={{ height: 1, background: '#F0EBE3', margin: '4px 0' }} />
                <button
                  type="button"
                  className="btn-menu-item"
                  style={{ color: '#9A5D08' }}
                  onClick={() => {
                    setActionsMenuOpen(false);
                    setClearAllMode('stock_only');
                  }}
                >
                  <RotateCcw size={14} /> Clear All Stock ({location.code})
                </button>
                <button
                  type="button"
                  className="btn-menu-item"
                  style={{ color: '#B44332' }}
                  onClick={() => {
                    setActionsMenuOpen(false);
                    setClearAllMode('archive_products');
                  }}
                >
                  <Trash2 size={14} /> Delete Hub Inventory ({location.code})
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TAB 1: STOCK TABLE */}
      {tab === 'stock' && (
        <>
          {/* Filter Bar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
              background: '#FFFFFF',
              border: '1px solid #E7E1D8',
              borderRadius: 12,
              padding: '10px 14px',
            }}
          >
            <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 200 }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#666B75' }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product or SKU..."
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 34px',
                  borderRadius: 8,
                  border: '1px solid #DFD6C8',
                  fontSize: 13,
                  background: '#FAF7F2',
                  color: '#1E1B16',
                }}
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{
                minWidth: 170,
                padding: '8px 34px 8px 12px',
                borderRadius: 8,
                border: '1px solid #DFD6C8',
                fontSize: 13,
                backgroundColor: '#FFFFFF',
                color: '#1E1B16',
              }}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'all', label: `All (${summaryCounts.total})` },
                  { id: 'low', label: `Low Stock (${summaryCounts.low})` },
                  { id: 'out', label: `Out of Stock (${summaryCounts.out})` },
                ] as const
              ).map((pill) => {
                const active = statusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: active ? '1px solid #1A2E40' : '1px solid #DFD6C8',
                      background: active ? '#1A2E40' : '#FFFFFF',
                      color: active ? '#FFFFFF' : '#3A322A',
                    }}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {batchFilter && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 10px',
                  borderRadius: 999,
                  background: '#FDF0D5',
                  border: '1px solid #E89B2D',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#8A5200',
                }}
              >
                Batch: {batchFilter}
                <button
                  type="button"
                  onClick={() => setBatchFilter('')}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8A5200', padding: 0 }}
                >
                  <X size={13} />
                </button>
              </span>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('');
                  setStatusFilter('all');
                  setBatchFilter('');
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  background: 'none',
                  border: 'none',
                  color: '#4B6B88',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={13} /> Clear
              </button>
            )}
          </div>

          {/* Sticky Table Card */}
          <div className="table-card">
            <div className="table-scroll">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th style={{ width: 112 }}>SKU</th>
                    <th>
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          font: 'inherit',
                          color: 'inherit',
                          textTransform: 'inherit',
                          letterSpacing: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        PRODUCT <ArrowDownUp size={12} />
                      </button>
                    </th>
                    <th>SALES UNIT &amp; CONV.</th>
                    <th style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => toggleSort('rate')}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          font: 'inherit',
                          color: 'inherit',
                          textTransform: 'inherit',
                          letterSpacing: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        GODOWN RATE <ArrowDownUp size={12} />
                      </button>
                    </th>
                    <th style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => toggleSort('available')}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          font: 'inherit',
                          color: 'inherit',
                          textTransform: 'inherit',
                          letterSpacing: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        AVAILABLE <ArrowDownUp size={12} />
                      </button>
                    </th>
                    <th style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => toggleSort('reserved')}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          font: 'inherit',
                          color: 'inherit',
                          textTransform: 'inherit',
                          letterSpacing: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        RESERVED <ArrowDownUp size={12} />
                      </button>
                    </th>
                    <th style={{ textAlign: 'right', width: 170 }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && items.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#666B75' }}>
                        Loading godown inventory…
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 40, color: '#666B75' }}>
                        <Package size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
                        <div style={{ fontWeight: 700, color: '#1A2E40', marginBottom: 4 }}>No SKUs match your filters</div>
                        <div style={{ fontSize: 12 }}>Try clearing search/status filters or import products via Excel/CSV.</div>
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => {
                      const avail = item.availableSalesQty ?? 0;
                      const reserved = item.reservedSalesQty ?? 0;
                      const isOut = avail <= 0;
                      const isLow = avail > 0 && avail <= (item.lowStockThreshold ?? 15);
                      const statusBg = isOut ? '#FDF0EE' : isLow ? '#FEF7E7' : '#ECF5EE';
                      const statusColor = isOut ? '#B44332' : isLow ? '#9A5D08' : '#2D6A3E';
                      const statusBorder = isOut ? '#F2CBC4' : isLow ? '#F3D8A0' : '#C3DEC9';
                      const isEditingThisRate = editingRateSku === item.sku;

                      return (
                        <tr key={item.sku} style={{ opacity: item.isArchived ? 0.62 : 1 }}>
                          <td>
                            <span
                              style={{
                                fontFamily: "'JetBrains Mono', monospace",
                                fontSize: 12,
                                fontWeight: 700,
                                color: '#1A2E40',
                                background: '#F7F4EE',
                                padding: '3px 7px',
                                borderRadius: 6,
                                border: '1px solid #E7E1D8',
                              }}
                            >
                              {item.sku}
                            </span>
                          </td>

                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <button
                                type="button"
                                onClick={() => setDetailModal({ item, editMode: false })}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  textAlign: 'left',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                  fontSize: 13.5,
                                  color: '#1A2E40',
                                }}
                              >
                                {item.name}
                              </button>
                              {item.isArchived && (
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: 6,
                                    background: '#F0EBE3',
                                    color: '#666B75',
                                  }}
                                >
                                  Archived
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#666B75', marginTop: 2 }}>{item.categoryName}</div>
                          </td>

                          <td>
                            <div style={{ fontWeight: 600, color: '#2C2E35', fontSize: 13 }}>
                              {item.salesUnit} ({item.unitWeightKg} {item.baseUnit})
                            </div>
                            <div style={{ fontSize: 11.5, color: '#666B75' }}>
                              MOQ: {formatUnitQty(item.minOrderQty ?? 1, item.salesUnit)}
                            </div>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            {isEditingThisRate ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={editingRateValue}
                                  onChange={(e) => setEditingRateValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveInlineRate(item);
                                    if (e.key === 'Escape') setEditingRateSku(null);
                                  }}
                                  autoFocus
                                  style={{
                                    width: 84,
                                    padding: '4px 6px',
                                    borderRadius: 6,
                                    border: '1px solid #1A2E40',
                                    fontSize: 13,
                                    textAlign: 'right',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                />
                                <button
                                  type="button"
                                  disabled={savingRateSku === item.sku}
                                  onClick={() => handleSaveInlineRate(item)}
                                  style={{
                                    background: '#1A2E40',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: 6,
                                    padding: '4px 6px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Check size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingRateSku(null)}
                                  style={{
                                    background: '#F0EBE3',
                                    color: '#3A322A',
                                    border: 'none',
                                    borderRadius: 6,
                                    padding: '4px 6px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ) : (
                              <div>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontWeight: 700, color: '#1A2E40', fontVariantNumeric: 'tabular-nums' }}>
                                    {formatRupees(item.ratePaise)}
                                  </span>
                                  <button
                                    type="button"
                                    title="Quick edit rate"
                                    onClick={() => {
                                      setEditingRateSku(item.sku);
                                      setEditingRateValue((item.ratePaise / 100).toFixed(2));
                                    }}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      cursor: 'pointer',
                                      color: '#666B75',
                                      padding: 2,
                                    }}
                                  >
                                    <Pencil size={12} />
                                  </button>
                                </div>
                                <div style={{ fontSize: 11.5, color: '#666B75', fontVariantNumeric: 'tabular-nums' }}>
                                  {formatRupees(item.ratePerBaseUnitPaise)}/{item.baseUnit}
                                </div>
                              </div>
                            )}
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '4px 10px',
                                borderRadius: 999,
                                fontSize: 12.5,
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                background: statusBg,
                                color: statusColor,
                                border: `1px solid ${statusBorder}`,
                              }}
                            >
                              {isOut && <AlertTriangle size={12} />}
                              {formatUnitQty(avail, item.salesUnit)}
                            </span>
                            {(item.damagedQuarantineQty ?? 0) > 0 && (
                              <div style={{ marginTop: 4 }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    fontSize: 11,
                                    fontWeight: 700,
                                    padding: '2px 7px',
                                    borderRadius: 6,
                                    background: '#FDF0EE',
                                    color: '#B44332',
                                    border: '1px solid #F2CBC4',
                                  }}
                                >
                                  Quarantine: {formatUnitQty(item.damagedQuarantineQty, item.salesUnit)}
                                </span>
                              </div>
                            )}
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            {reserved <= 0 ? (
                              <span style={{ color: '#9CA3AF', fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>0</span>
                            ) : (
                              <button
                                type="button"
                                title={`Physical On Hand: ${formatUnitQty(avail + reserved, item.salesUnit)}`}
                                onClick={() => setReservationsModalItem(item)}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: 999,
                                  fontSize: 12.5,
                                  fontWeight: 700,
                                  fontVariantNumeric: 'tabular-nums',
                                  background: '#EEF3F7',
                                  color: '#1A2E40',
                                  border: '1px solid #C8D6E3',
                                  cursor: 'pointer',
                                }}
                              >
                                {formatUnitQty(reserved, item.salesUnit)}
                              </button>
                            )}
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              {item.isLoose && item.sourceProductId && !item.isArchived && (
                                <button
                                  type="button"
                                  onClick={() => setBreakPackItem(item)}
                                  style={{
                                    padding: '5px 9px',
                                    borderRadius: 7,
                                    fontSize: 11.5,
                                    fontWeight: 700,
                                    background: '#ECF5EE',
                                    color: '#2D6A3E',
                                    border: '1px solid #C3DEC9',
                                    cursor: 'pointer',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  Break Pack
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDetailModal({ item, editMode: false })}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: 7,
                                  fontSize: 12,
                                  fontWeight: 700,
                                  background: '#1A2E40',
                                  color: '#FFFFFF',
                                  border: 'none',
                                  cursor: 'pointer',
                                }}
                              >
                                Adjust
                              </button>
                              <button
                                type="button"
                                data-row-overflow-btn="true"
                                title="More actions"
                                onClick={(e) => openRowMenu(e, item)}
                                style={{
                                  padding: '5px 7px',
                                  borderRadius: 7,
                                  background: '#FFFFFF',
                                  color: '#3A322A',
                                  border: '1px solid #DFD6C8',
                                  cursor: 'pointer',
                                }}
                              >
                                <MoreHorizontal size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Pagination Strip */}
            <div className="table-card-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span>
                  Showing <strong>{startRow}–{endRow}</strong> of <strong>{totalFiltered}</strong> SKUs
                </span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#666B75' }}>
                  Rows per page
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    style={{
                      padding: '4px 28px 4px 8px',
                      borderRadius: 6,
                      border: '1px solid #DFD6C8',
                      fontSize: 12,
                      backgroundColor: '#FFFFFF',
                      color: '#1E1B16',
                    }}
                  >
                    {[10, 15, 25, 50].map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: '1px solid #DFD6C8',
                    background: '#FFFFFF',
                    color: page <= 1 ? '#9CA3AF' : '#1A2E40',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: page <= 1 ? 'not-allowed' : 'pointer',
                  }}
                >
                  « Prev
                </button>
                {pageNumbers.map((pn) => (
                  <button
                    key={pn}
                    type="button"
                    onClick={() => setPage(pn)}
                    style={{
                      minWidth: 30,
                      padding: '5px 8px',
                      borderRadius: 6,
                      border: pn === page ? '1px solid #1A2E40' : '1px solid #DFD6C8',
                      background: pn === page ? '#1A2E40' : '#FFFFFF',
                      color: pn === page ? '#FFFFFF' : '#1A2E40',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {pn}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: '1px solid #DFD6C8',
                    background: '#FFFFFF',
                    color: page >= totalPages ? '#9CA3AF' : '#1A2E40',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: page >= totalPages ? 'not-allowed' : 'pointer',
                  }}
                >
                  Next »
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: STOCK MOVEMENTS */}
      {tab === 'movements' && (
        <div className="stack" style={{ gap: 12 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              background: '#FFFFFF',
              border: '1px solid #E7E1D8',
              borderRadius: 12,
              padding: '10px 14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                value={movementSkuFilter}
                onChange={(e) => setMovementSkuFilter(e.target.value.toUpperCase())}
                placeholder="Filter by SKU..."
                style={{
                  width: 150,
                  padding: '7px 10px',
                  borderRadius: 8,
                  border: '1px solid #DFD6C8',
                  fontSize: 12.5,
                  background: '#FAF7F2',
                }}
              />
              <select
                value={movementTypeFilter}
                onChange={(e) => setMovementTypeFilter(e.target.value)}
                style={{
                  minWidth: 160,
                  padding: '7px 34px 7px 10px',
                  borderRadius: 8,
                  border: '1px solid #DFD6C8',
                  fontSize: 12.5,
                  backgroundColor: '#FFFFFF',
                }}
              >
                <option value="">All Movement Types</option>
                <option value="RECEIVE">Stock Received</option>
                <option value="ADJUST">Manual Adjustment</option>
                <option value="IMPORT">Excel / CSV Import</option>
                <option value="BOOKING">Booking Hold / Fulfil</option>
                <option value="INVOICE">POS Invoice</option>
                <option value="RETURN">Customer Return</option>
                <option value="BULK_CLEAR">Bulk Clear</option>
              </select>
              {movementRefFilter && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#FDF0D5',
                    border: '1px solid #E89B2D',
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#8A5200',
                  }}
                >
                  Ref: {movementRefFilter}
                  <button
                    type="button"
                    onClick={() => setMovementRefFilter('')}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: '#8A5200' }}
                  >
                    <X size={13} />
                  </button>
                </span>
              )}
              {(movementSkuFilter || movementRefFilter || movementTypeFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setMovementSkuFilter('');
                    setMovementRefFilter('');
                    setMovementTypeFilter('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#4B6B88',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Clear Filters
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  `stock-movements-${location.code}.csv`,
                  ['Time (IST)', 'SKU', 'Product', 'Type', 'Change', 'After Avail', 'Ref ID', 'Batch', 'Actor', 'Reason'],
                  movements.map((m) => [
                    formatIstTimestamp(m.createdAt),
                    m.sku,
                    m.productName,
                    m.refType,
                    `${m.changeQty > 0 ? '+' : ''}${m.changeQty} ${m.salesUnit}`,
                    m.afterQty ?? 0,
                    m.refId || '',
                    m.batchNo || '',
                    m.actorName,
                    m.reason,
                  ])
                )
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: '#FFFFFF',
                color: '#1A2E40',
                border: '1px solid #DFD6C8',
                borderRadius: 8,
                padding: '7px 12px',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Download size={14} /> Export Movements CSV
            </button>
          </div>

          <div className="table-card">
            <div className="table-scroll">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>TIME (IST)</th>
                    <th>SKU / PRODUCT</th>
                    <th>TYPE</th>
                    <th style={{ textAlign: 'right' }}>CHANGE</th>
                    <th style={{ textAlign: 'right' }}>AFTER AVAIL</th>
                    <th>REF / BATCH</th>
                    <th>ACTOR</th>
                    <th>REASON</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && movements.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 36, color: '#666B75' }}>
                        Loading stock movements…
                      </td>
                    </tr>
                  ) : movements.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 36, color: '#666B75' }}>
                        No stock movements recorded yet for this filter.
                      </td>
                    </tr>
                  ) : (
                    movements.map((m) => {
                      const positive = Number(m.changeQty) > 0;
                      const negative = Number(m.changeQty) < 0;
                      const changeLabel = `${positive ? '+' : ''}${formatUnitQty(Number(m.changeQty), m.salesUnit || 'Unit')}`;
                      return (
                        <tr key={m.id}>
                          <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: '#666B75' }}>
                            {formatIstTimestamp(m.createdAt)}
                          </td>
                          <td>
                            <div style={{ fontWeight: 700, color: '#1A2E40', fontSize: 12.5 }}>{m.sku}</div>
                            <div style={{ fontSize: 11.5, color: '#666B75' }}>{m.productName}</div>
                          </td>
                          <td>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '3px 8px',
                                borderRadius: 6,
                                background: '#F3EDE4',
                                color: '#3A322A',
                              }}
                            >
                              {m.refType}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            <span
                              style={{
                                fontWeight: 700,
                                color: positive ? '#2D6A3E' : negative ? '#B44332' : '#666B75',
                              }}
                            >
                              {changeLabel}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                            {formatUnitQty(Number(m.afterQty ?? 0), m.salesUnit || 'Unit')}
                          </td>
                          <td style={{ fontSize: 12, color: '#4B6B88' }}>
                            {m.refId && <div>{m.refId}</div>}
                            {m.batchNo && <div style={{ color: '#666B75', fontSize: 11 }}>Batch: {m.batchNo}</div>}
                            {!m.refId && !m.batchNo && '—'}
                          </td>
                          <td style={{ fontSize: 12, color: '#2C2E35' }}>{m.actorName}</td>
                          <td style={{ fontSize: 12, color: '#666B75', maxWidth: 260 }}>
                            <div>{m.reason}</div>
                            {m.note && <div style={{ fontSize: 11, color: '#9CA3AF' }}>{m.note}</div>}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-card-footer">
              <span>Showing {movements.length} stock movements</span>
            </div>
          </div>
        </div>
      )}

      {/* Row Overflow Portal Menu */}
      {rowMenu &&
        createPortal(
          <div
            data-row-overflow-menu="true"
            style={{
              position: 'fixed',
              top: rowMenu.top,
              left: rowMenu.left,
              width: 210,
              background: '#FFFFFF',
              border: '1px solid #E7E1D8',
              borderRadius: 10,
              boxShadow: '0 14px 32px rgba(26,46,64,0.18)',
              zIndex: 1100,
              padding: 6,
            }}
          >
            <button
              type="button"
              className="btn-menu-item"
              onClick={() => {
                const target = rowMenu.item;
                setRowMenu(null);
                setReservationsModalItem(target);
              }}
            >
              <Package size={14} /> View Batches (FEFO)
            </button>
            <button
              type="button"
              className="btn-menu-item"
              onClick={() => {
                const target = rowMenu.item;
                setRowMenu(null);
                setMovementSkuFilter(target.sku);
                setTab('movements');
              }}
            >
              <History size={14} /> Item History
            </button>
            <button
              type="button"
              className="btn-menu-item"
              onClick={() => handlePrintShelfLabel(rowMenu.item)}
            >
              <Printer size={14} /> Print Shelf Label
            </button>
            {(rowMenu.item.damagedQuarantineQty ?? 0) > 0 && (
              <button
                type="button"
                className="btn-menu-item"
                style={{ color: '#B44332' }}
                onClick={() => {
                  const target = rowMenu.item;
                  setRowMenu(null);
                  setQuarantineItem(target);
                  setQuarQty(String(target.damagedQuarantineQty));
                  setQuarRefDoc('');
                }}
              >
                <AlertTriangle size={14} /> Release / Write-Off Quarantine
              </button>
            )}
            {!rowMenu.item.isArchived && (
              <button
                type="button"
                className="btn-menu-item"
                style={{ color: '#9A5D08' }}
                onClick={() => handleClearSingleSku(rowMenu.item)}
              >
                <RotateCcw size={14} /> Clear Stock (Set to 0)
              </button>
            )}
            {isSuperAdmin && !rowMenu.item.isArchived && (
              <>
                <div style={{ height: 1, background: '#F0EBE3', margin: '4px 0' }} />
                <button
                  type="button"
                  className="btn-menu-item"
                  style={{ color: '#B44332' }}
                  onClick={() => handleSoftDeleteSku(rowMenu.item)}
                >
                  <Trash2 size={14} /> Delete Product
                </button>
              </>
            )}
            {rowMenu.item.isArchived && (
              <>
                <div style={{ height: 1, background: '#F0EBE3', margin: '4px 0' }} />
                <button
                  type="button"
                  className="btn-menu-item"
                  style={{ color: '#2D6A3E' }}
                  onClick={() => handleRestoreSku(rowMenu.item)}
                >
                  <ArchiveRestore size={14} /> Restore Product
                </button>
              </>
            )}
          </div>,
          document.body
        )}

      {/* Modals */}
      {showAddModal && (
        <GodownAddProductDrawer
          token={token}
          location={location}
          categories={categories}
          onClose={() => setShowAddModal(false)}
          onCreated={() => {
            setShowAddModal(false);
            showToast('New product added to godown');
            loadStock();
            onDataChanged();
          }}
        />
      )}

      {showReceiveModal && (
        <ReceiveStockModal
          token={token}
          items={allItemsUnfiltered.filter((i) => !i.isArchived)}
          location={location}
          onClose={() => setShowReceiveModal(false)}
          onSuccess={(msg) => {
            setShowReceiveModal(false);
            showToast(msg);
            loadStock();
            onDataChanged();
          }}
        />
      )}

      {showImportModal && (
        <InventoryImportModal
          token={token}
          location={location}
          onClose={() => setShowImportModal(false)}
          onCommitted={() => {
            loadStock();
            onDataChanged();
          }}
          onShowImportedSkus={(bId) => {
            setShowImportModal(false);
            setBatchFilter(bId);
            setTab('stock');
          }}
          onViewInMovements={(bId) => {
            setShowImportModal(false);
            setMovementRefFilter(bId);
            setTab('movements');
          }}
        />
      )}

      {clearAllMode && (
        <ClearWholeTableModal
          token={token}
          items={allItemsUnfiltered.filter((i) => !i.isArchived)}
          location={location}
          initialMode={clearAllMode}
          onClose={() => setClearAllMode(null)}
          onCleared={(msg) => {
            setClearAllMode(null);
            showToast(msg);
            loadStock();
            onDataChanged();
          }}
        />
      )}

      {detailModal && (
        <ProductStockDetailModal
          token={token}
          item={detailModal.item}
          categories={categories}
          location={location}
          isSuperAdmin={isSuperAdmin}
          initialEditMode={detailModal.editMode}
          onClose={() => setDetailModal(null)}
          onSuccess={(msg) => {
            setDetailModal(null);
            showToast(msg);
            loadStock();
            onDataChanged();
          }}
        />
      )}

      {breakPackItem && (
        <BreakOpenPackModal
          token={token}
          looseItem={breakPackItem}
          sourceItem={items.find((x) => x.productId === breakPackItem.sourceProductId) ?? null}
          location={location}
          onClose={() => setBreakPackItem(null)}
          onSuccess={(msg) => {
            setBreakPackItem(null);
            showToast(msg);
            loadStock();
            onDataChanged();
          }}
        />
      )}

      {reservationsModalItem && (
        <ReservationsPopoverModal
          token={token}
          item={reservationsModalItem}
          location={location}
          onClose={() => setReservationsModalItem(null)}
        />
      )}

      {quarantineItem && (
        <ModalCard
          open={true}
          onClose={() => setQuarantineItem(null)}
          size="lg"
          title="Release / Write-Off Quarantine"
          subtitle={`${quarantineItem.name} (${quarantineItem.sku}) · In Quarantine: ${formatUnitQty(quarantineItem.damagedQuarantineQty, quarantineItem.salesUnit)}`}
          icon={<AlertTriangle size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setQuarantineItem(null)}>Cancel</button>
              <button type="submit" form="quarantine-out-form" className="btn btn-danger" disabled={quarSubmitting}>
                {quarSubmitting ? 'Logging...' : 'Confirm Quarantine Exit'}
              </button>
            </>
          }
        >
          <form
            id="quarantine-out-form"
            style={{ display: 'grid', gap: 12 }}
            onSubmit={async (e) => {
              e.preventDefault();
              setQuarSubmitting(true);
              try {
                await adminApi.quarantineOut(token, quarantineItem.sku, godownId, {
                  quantity: Number(quarQty),
                  reason: quarReason,
                  reference_doc: quarRefDoc.trim(),
                });
                showToast(`Logged QUARANTINE_OUT for ${quarantineItem.sku}`);
                setQuarantineItem(null);
                await loadStock();
                onDataChanged();
              } catch (err: any) {
                showToast(err?.message || 'Quarantine exit failed', 'err');
              } finally {
                setQuarSubmitting(false);
              }
            }}
          >
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Quantity ({quarantineItem.salesUnit}) *</label>
              <input className="input" type="number" min="1" max={quarantineItem.damagedQuarantineQty} style={{ width: '100%' }} value={quarQty} onChange={(e) => setQuarQty(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Reason *</label>
              <select className="select" style={{ width: '100%' }} value={quarReason} onChange={(e) => setQuarReason(e.target.value)}>
                <option value="Returned to supplier">Returned to supplier</option>
                <option value="Authorized write-off / disposal">Authorized write-off / disposal</option>
                <option value="Downgraded / Salvage">Downgraded / Salvage</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Reference Document # *</label>
              <input className="input" style={{ width: '100%' }} value={quarRefDoc} onChange={(e) => setQuarRefDoc(e.target.value)} placeholder="e.g. RTN-2026-042" required />
            </div>
          </form>
        </ModalCard>
      )}
    </div>
  );
}
