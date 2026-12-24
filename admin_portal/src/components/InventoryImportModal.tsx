import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, History, X } from 'lucide-react';
import { adminApi, exportRowsToCsv } from '../services/api';
import { DetailModal } from './DetailModal';

const TARGET_FIELDS = [
  { value: '', label: '— Ignore —' },
  { value: 'sku', label: 'SKU (sku)' },
  { value: 'product_name', label: 'Product Name (product_name)' },
  { value: 'category', label: 'Category (category)' },
  { value: 'sales_unit', label: 'Sales Unit (sales_unit)' },
  { value: 'unit_weight_kg', label: 'Unit Weight kg (unit_weight_kg)' },
  { value: 'godown_rate', label: 'Godown Rate ₹ (godown_rate)' },
  { value: 'quantity', label: 'Quantity (quantity)' },
  { value: 'reorder_level', label: 'Reorder Level (reorder_level)' },
  { value: 'batch_no', label: 'Batch No (batch_no)' },
  { value: 'expiry_date', label: 'Expiry Date (expiry_date)' },
  { value: 'note', label: 'Note (note)' },
];

export function InventoryImportModal({
  token,
  location,
  onClose,
  onCommitted,
  onShowImportedSkus,
  onViewInMovements,
}: {
  token: string;
  location: { id: string; name: string; code: string };
  onClose: () => void;
  onCommitted: () => void;
  onShowImportedSkus: (batchId: string) => void;
  onViewInMovements: (batchId: string) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 'history'>(1);
  const [mode, setMode] = useState<'catalog_upsert' | 'bulk_stock_in' | 'set_physical_count'>('catalog_upsert');
  const [file, setFile] = useState<File | null>(null);
  const [sheetName, setSheetName] = useState<string>('');
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<any | null>(null);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [commitResult, setCommitResult] = useState<any | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === 'history') {
      adminApi
        .getImportHistory(token, location.id)
        .then((r) => setHistory(r.batches || []))
        .catch(() => {});
    }
  }, [step, token, location.id]);

  const runPreview = async (customMapping?: Record<string, string>, customSheet?: string) => {
    if (!file) {
      setError('Select a .csv or .xlsx file first');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.previewInventoryImport(token, {
        file,
        godownId: location.id,
        mode,
        sheetName: customSheet ?? (sheetName || undefined),
        columnMapping: customMapping ?? (Object.keys(columnMapping).length > 0 ? columnMapping : undefined),
      });
      setPreview(res);
      setColumnMapping(res.column_mapping || {});
      if (!customMapping) setStep(2);
    } catch (err: any) {
      setError(err.message || 'Preview failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!preview?.preview_token) return;
    setLoading(true);
    setError(null);
    try {
      const idempotencyKey = `${preview.file_hash}_${preview.preview_token}`;
      const res = await adminApi.commitInventoryImport(token, {
        preview_token: preview.preview_token,
        skip_invalid: skipInvalid,
        idempotency_key: idempotencyKey,
      });
      setCommitResult(res);
      setStep(4);
      onCommitted();
    } catch (err: any) {
      setError(err.message || 'Commit failed');
    } finally {
      setLoading(false);
    }
  };

  const downloadErrorsCsv = () => {
    if (!preview?.rows) return;
    const errs = preview.rows.filter((r: any) => r.action === 'ERROR');
    exportRowsToCsv(
      `import-errors-${location.code}.csv`,
      ['Row', 'SKU', 'Product Name', 'Error'],
      errs.map((r: any) => [r.rowNumber, r.sku, r.productName, r.error || 'Invalid row'])
    );
  };

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title="Import Excel / CSV Inventory"
      subtitle={`Scoped to ${location.name} (${location.code}) · Max 5 MB / 5,000 rows`}
      badgeText={step === 'history' ? 'Import History' : `Step ${step} of 4`}
      badgeClassName="pill badge-packed"
      icon={<FileSpreadsheet size={20} />}
      maxWidth={820}
      footerActions={
        <>
          {step !== 'history' && (
            <button type="button" className="btn btn-outline" onClick={() => setStep('history')}>
              <History size={13} /> Import History
            </button>
          )}
          {step === 'history' && (
            <button type="button" className="btn btn-outline" onClick={() => setStep(1)}>
              ← Back to Import
            </button>
          )}
          {step === 1 && (
            <button type="button" className="btn btn-primary" disabled={!file || loading} onClick={() => void runPreview()}>
              {loading ? 'Parsing...' : 'Next: Map Columns →'}
            </button>
          )}
          {step === 2 && (
            <>
              <button type="button" className="btn btn-outline" onClick={() => setStep(1)}>
                ← Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading}
                onClick={async () => {
                  await runPreview(columnMapping, sheetName);
                  setStep(3);
                }}
              >
                {loading ? 'Validating...' : 'Next: Preview & Validate →'}
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <button type="button" className="btn btn-outline" onClick={() => setStep(2)}>
                ← Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading || (preview?.summary?.errors > 0 && !skipInvalid)}
                onClick={() => void handleCommit()}
              >
                {loading ? 'Committing...' : 'Commit Import'}
              </button>
            </>
          )}
        </>
      }
    >
      {error && (
        <div className="pill badge-due" style={{ display: 'block', padding: '10px 12px', borderRadius: 10 }}>
          {error}
        </div>
      )}

      {/* Target Godown Banner + 4-Step Indicator */}
      {step !== 'history' && (
        <div style={{ display: 'grid', gap: 10 }}>
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 10,
              background: '#EEF3F7',
              border: '1px solid #C8D6E3',
              fontSize: 12.5,
              color: '#1A2E40',
            }}
          >
            <strong>Target Godown: {location.name} ({location.code})</strong> — changes apply to this godown only.
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
              fontSize: 12,
              fontWeight: 600,
              color: '#666B75',
            }}
          >
            {[
              { id: 1, label: '1. Upload & Mode' },
              { id: 2, label: '2. Map Columns' },
              { id: 3, label: '3. Preview Changes' },
              { id: 4, label: '4. Confirm' },
            ].map((s, idx) => (
              <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: step === s.id ? '#1A2E40' : Number(step) > s.id ? '#ECF5EE' : '#F3EDE4',
                    color: step === s.id ? '#FFFFFF' : Number(step) > s.id ? '#2D6A3E' : '#3A322A',
                    fontWeight: 700,
                  }}
                >
                  {s.label}
                </span>
                {idx < 3 && <span style={{ color: '#9CA3AF' }}>→</span>}
              </span>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: 11.5 }}
              onClick={() => void adminApi.downloadInventoryExport(token, location.id, 'template')}
            >
              Download Template (.xlsx)
            </button>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: 11.5 }}
              onClick={() => void adminApi.downloadInventoryExport(token, location.id, 'xlsx')}
            >
              Download Current Stock (.xlsx)
            </button>
          </div>

          <div>
            <strong style={{ display: 'block', fontSize: 12.5, marginBottom: 8 }}>1. Select Import Mode *</strong>
            <div style={{ display: 'grid', gap: 8 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 12.5 }}>
                <input type="radio" checked={mode === 'catalog_upsert'} onChange={() => setMode('catalog_upsert')} />
                <span>
                  <strong>Update Products &amp; Prices Only:</strong> Adds new products and updates name, category, unit, weight, price, and low-stock limit. Does not change stock counts.
                </span>
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 12.5 }}>
                <input type="radio" checked={mode === 'bulk_stock_in'} onChange={() => setMode('bulk_stock_in')} />
                <span>
                  <strong>Add New Stock:</strong> Adds the quantity from your file on top of current available stock (use for new deliveries or opening stock).
                </span>
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 12.5 }}>
                <input type="radio" checked={mode === 'set_physical_count'} onChange={() => setMode('set_physical_count')} />
                <span>
                  <strong>Set Exact Stock Count:</strong> Replaces stock with the physical count in your file (including reserved bags). Blocks any row lower than reserved.
                </span>
              </label>
            </div>
          </div>

          {/* Before you upload checklist */}
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 10,
              background: '#FAF7F2',
              border: '1px solid #E7E1D8',
              fontSize: 12,
              lineHeight: 1.55,
              color: '#3A322A',
            }}
          >
            <strong style={{ display: 'block', marginBottom: 4, color: '#1A2E40' }}>Before you upload</strong>
            <div>• Accepted formats: <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> (max <strong>5 MB</strong>, <strong>5,000</strong> rows).</div>
            <div>• Required columns: <code>sku</code>, <code>product_name</code>, <code>category</code>, <code>sales_unit</code>, <code>unit_weight_kg</code>, <code>godown_rate</code>, <code>quantity</code> (depending on selected mode).</div>
            <div>• Optional columns: <code>reorder_level</code>, <code>batch_no</code>, <code>expiry_date</code> (<code>YYYY-MM-DD</code>), <code>note</code>.</div>
            <div>• Formatting note: No <code>₹</code> symbols, commas, or <code>reserved</code> column needed.</div>
          </div>

          <div
            style={{
              border: '2px dashed var(--pos-border)',
              borderRadius: 12,
              padding: 20,
              textAlign: 'center',
              background: 'var(--pos-bg)',
            }}
          >
            <Download size={22} color="var(--pos-navy)" style={{ marginBottom: 6 }} />
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              style={{ display: 'none' }}
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setPreview(null);
              }}
            />
            {file ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#1A2E40' }}>
                  {file.name} ({(file.size / 1024).toFixed(1)} KB)
                </span>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: 12, padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  onClick={() => {
                    setFile(null);
                    setPreview(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  <X size={13} /> Remove
                </button>
              </div>
            ) : (
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#666B75', marginBottom: 10 }}>
                  Select a <code>.xlsx</code>, <code>.xls</code>, or <code>.csv</code> spreadsheet from your computer
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose File
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {step === 2 && preview && (
        <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 12 }}>
          {preview.sheet_names?.length > 1 && (
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Excel Sheet</label>
              <select
                className="select"
                value={sheetName || preview.sheet_names[0]}
                onChange={(e) => {
                  setSheetName(e.target.value);
                  void runPreview(columnMapping, e.target.value);
                }}
              >
                {preview.sheet_names.map((s: string) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}

          <div style={{ fontSize: 12.5, fontWeight: 700 }}>Map Spreadsheet Columns</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {(preview.detected_headers || []).map((h: string) => (
              <div key={h} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>{h}</span>
                <select
                  className="select"
                  style={{ width: 210 }}
                  value={columnMapping[h] || ''}
                  onChange={(e) => setColumnMapping((p) => ({ ...p, [h]: e.target.value }))}
                >
                  {TARGET_FIELDS.map((tf) => (
                    <option key={tf.value} value={tf.value}>{tf.label}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {step === 3 && preview && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="card" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>
              Rows: {preview.summary.totalRows} · New SKUs: {preview.summary.newSkus} · Updates: {preview.summary.updates} ·{' '}
              <span style={{ color: preview.summary.errors > 0 ? 'var(--pos-due)' : 'var(--pos-sage)' }}>
                Errors: {preview.summary.errors}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {preview.summary.errors > 0 && (
                <>
                  <button type="button" className="btn btn-outline" style={{ fontSize: 11.5 }} onClick={downloadErrorsCsv}>
                    Download Error Rows (.csv)
                  </button>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                    <input type="checkbox" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />
                    Skip invalid rows &amp; import valid ({preview.summary.totalRows - preview.summary.errors})
                  </label>
                </>
              )}
            </div>
          </div>

          <div className="card" style={{ padding: 0, maxHeight: 320, overflow: 'auto' }}>
            <table className="inv-table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Status</th>
                  <th>Before → After / Error</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r: any) => (
                  <tr key={r.rowNumber} style={r.action === 'ERROR' ? { background: 'rgba(180,67,50,0.06)' } : undefined}>
                    <td>{r.rowNumber}</td>
                    <td style={{ fontWeight: 700 }}>{r.sku || '—'}</td>
                    <td>{r.productName || '—'}</td>
                    <td>
                      <span
                        className={`pill ${
                          r.action === 'ERROR'
                            ? 'badge-due'
                            : r.action === 'NEW'
                            ? 'badge-active'
                            : 'badge-packed'
                        }`}
                      >
                        {r.action}
                      </span>
                    </td>
                    <td style={{ color: r.action === 'ERROR' ? 'var(--pos-due)' : 'var(--pos-charcoal)', fontSize: 12 }}>
                      {r.action === 'ERROR' ? r.error : r.diffSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {step === 4 && commitResult && (
        <div className="card" style={{ padding: '20px', display: 'grid', gap: 12, textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--pos-sage)' }}>
            Import Committed ({commitResult.batchId})
          </div>
          <div style={{ fontSize: 13 }}>
            <strong>{commitResult.insertedCount}</strong> added · <strong>{commitResult.updatedCount}</strong> updated ·{' '}
            <strong>{commitResult.failedCount}</strong> skipped
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onShowImportedSkus(commitResult.batchId);
                onClose();
              }}
            >
              Show Imported SKUs
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                onViewInMovements(commitResult.batchId);
                onClose();
              }}
            >
              View in Stock Movements
            </button>
          </div>
        </div>
      )}

      {step === 'history' && (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="inv-table">
            <thead>
              <tr>
                <th>Batch ID</th>
                <th>Mode</th>
                <th>Filename</th>
                <th>Counts</th>
                <th>Uploaded By</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--pos-muted)' }}>
                    No import batches recorded yet.
                  </td>
                </tr>
              ) : (
                history.map((b) => (
                  <tr key={b.id}>
                    <td style={{ fontWeight: 700 }}>{b.batch_id}</td>
                    <td>{b.mode}</td>
                    <td>{b.filename}</td>
                    <td className="tabular">
                      +{b.inserted_count} / ~{b.updated_count} / !{b.failed_count}
                    </td>
                    <td>{b.uploaded_by_name}</td>
                    <td style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                      {new Date(b.created_at).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </DetailModal>
  );
}
