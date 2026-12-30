import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export interface BreadcrumbItem {
  id: string;
  label: string;
}

export function Breadcrumbs({
  rootLabel,
  onRootClick,
  groupLabel,
  groupItems,
  activeItemId,
  onSelectGroupItem,
  pageLabel,
  subCrumb,
  onPageClick,
}: {
  rootLabel: string;
  onRootClick: () => void;
  groupLabel?: string;
  groupItems?: BreadcrumbItem[];
  activeItemId?: string;
  onSelectGroupItem?: (id: string) => void;
  pageLabel: string;
  subCrumb?: string | null;
  onPageClick?: () => void;
}) {
  const [groupOpen, setGroupOpen] = useState(false);
  const popRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (!groupOpen) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setGroupOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGroupOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [groupOpen]);

  const hasSub = Boolean(subCrumb);

  return (
    <nav aria-label="Breadcrumb" className="crumbs-nav">
      <ol className="crumbs-list">
        <li className="crumbs-item">
          <button type="button" className="crumbs-link" onClick={onRootClick}>
            {rootLabel}
          </button>
        </li>

        {groupLabel && (
          <li className="crumbs-item" style={{ position: 'relative' }} ref={popRef}>
            <ChevronRight size={13} className="crumbs-sep" aria-hidden="true" />
            {groupItems && groupItems.length > 0 && onSelectGroupItem ? (
              <>
                <button
                  type="button"
                  className="crumbs-link crumbs-group-btn"
                  aria-expanded={groupOpen}
                  aria-haspopup="menu"
                  onClick={() => setGroupOpen((o) => !o)}
                >
                  <span>{groupLabel}</span>
                  <ChevronDown size={12} />
                </button>
                {groupOpen && (
                  <div className="crumbs-popover" role="menu">
                    {groupItems.map((it) => {
                      const isCur = it.id === activeItemId;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          role="menuitem"
                          className={`crumbs-pop-item ${isCur ? 'active' : ''}`}
                          onClick={() => {
                            setGroupOpen(false);
                            onSelectGroupItem(it.id);
                          }}
                        >
                          {it.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <span className="crumbs-muted">{groupLabel}</span>
            )}
          </li>
        )}

        <li className="crumbs-item">
          <ChevronRight size={13} className="crumbs-sep" aria-hidden="true" />
          {hasSub && onPageClick ? (
            <button type="button" className="crumbs-link" onClick={onPageClick}>
              {pageLabel}
            </button>
          ) : (
            <strong className="crumbs-leaf" aria-current="page" title={pageLabel}>
              {pageLabel}
            </strong>
          )}
        </li>

        {hasSub && subCrumb && (
          <li className="crumbs-item">
            <ChevronRight size={13} className="crumbs-sep" aria-hidden="true" />
            <strong className="crumbs-leaf" aria-current="page" title={subCrumb}>
              {subCrumb}
            </strong>
          </li>
        )}
      </ol>
    </nav>
  );
}
