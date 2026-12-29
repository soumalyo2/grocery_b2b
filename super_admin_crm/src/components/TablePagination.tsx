export function TablePagination({
  total,
  page,
  limit,
  onPageChange,
  onLimitChange,
  itemLabel = 'records',
}: {
  total: number;
  page: number;
  limit: number;
  onPageChange: (p: number) => void;
  onLimitChange: (l: number) => void;
  itemLabel?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * limit + 1;
  const end = Math.min(total, safePage * limit);

  const pageNumbers: number[] = [];
  const winStart = Math.max(1, safePage - 2);
  const winEnd = Math.min(totalPages, winStart + 4);
  for (let p = winStart; p <= winEnd; p++) pageNumbers.push(p);

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: '10px 16px',
        borderTop: '1px solid var(--pos-border)',
        background: 'var(--pos-surface)',
        fontSize: 12,
        color: 'var(--pos-muted)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span className="tabular">
          Showing <strong>{start}–{end}</strong> of <strong>{total}</strong> {itemLabel}
        </span>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span>Rows per page:</span>
          <select
            className="select"
            style={{ width: 'auto', padding: '4px 28px 4px 10px', fontSize: 12 }}
            value={limit}
            onChange={(e) => {
              onLimitChange(Number(e.target.value));
              onPageChange(1);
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

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <button
          type="button"
          className="btn btn-outline"
          style={{ padding: '4px 9px', fontSize: 11.5 }}
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          « Prev
        </button>
        {pageNumbers.map((n) => (
          <button
            key={n}
            type="button"
            className={`btn ${n === safePage ? 'btn-primary' : 'btn-outline'}`}
            style={{ padding: '4px 9px', fontSize: 11.5, minWidth: 30 }}
            onClick={() => onPageChange(n)}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          className="btn btn-outline"
          style={{ padding: '4px 9px', fontSize: 11.5 }}
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          Next »
        </button>
      </div>
    </div>
  );
}
