import { CATEGORY_ICONS, Locale, translations } from '../i18n/translations';
import { PinSummary } from '../types/api';

export type MyPinsFilter = 'all' | 'published' | 'reserved';

interface MyPinsPanelProps {
  locale: Locale;
  filter: Exclude<MyPinsFilter, 'all'>;
  published: PinSummary[];
  reserved: PinSummary[];
  loading: boolean;
  error: boolean;
  onFilterChange: (filter: MyPinsFilter) => void;
  onSelect: (pin: PinSummary) => void;
  onClose: () => void;
}

export function MyPinsPanel({
  locale,
  filter,
  published,
  reserved,
  loading,
  error,
  onFilterChange,
  onSelect,
  onClose,
}: MyPinsPanelProps) {
  const t = translations[locale];
  const items = filter === 'published' ? published : reserved;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="bottom-sheet my-pins-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t.myPins}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <header className="sheet-header">
          <h2>📌 {t.myPins}</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label={t.close}>
            ✕
          </button>
        </header>

        <div className="my-pins-tabs" role="tablist" aria-label={t.myPins}>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            className="mode-filter-chip"
            onClick={() => onFilterChange('all')}
          >
            🗺️ {t.myPinsAll}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'published'}
            className={`mode-filter-chip ${filter === 'published' ? 'active' : ''}`}
            onClick={() => onFilterChange('published')}
          >
            📌 {t.myPinsPublished}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'reserved'}
            className={`mode-filter-chip ${filter === 'reserved' ? 'active' : ''}`}
            onClick={() => onFilterChange('reserved')}
          >
            ✅ {t.myPinsReservations}
          </button>
        </div>

        {loading && <p className="my-pins-status">{t.myPinsLoading}</p>}
        {!loading && error && (
          <p className="my-pins-status my-pins-status-error">{t.myPinsLoadError}</p>
        )}
        {!loading && !error && items.length === 0 && (
          <p className="my-pins-status">{t.myPinsEmpty}</p>
        )}

        {!loading && !error && items.length > 0 && (
          <ul className="my-pins-list">
            {items.map((pin) => (
              <li key={pin.id}>
                <button type="button" className="my-pins-item" onClick={() => onSelect(pin)}>
                  <span className="my-pins-emoji" aria-hidden="true">
                    {CATEGORY_ICONS[pin.category]}
                  </span>
                  <span className="my-pins-info">
                    <strong>{pin.title}</strong>
                    <small>
                      {pin.status === 'disponible'
                        ? t.statusAvailable
                        : pin.status === 'reservado'
                          ? t.statusReserved
                          : t.statusCollected}
                    </small>
                  </span>
                  <span className="my-pins-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
