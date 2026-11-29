import React, { useEffect, useState } from 'react';
import {
  CATEGORY_ICONS,
  Locale,
  PIN_CATEGORY_LIST,
  TRANSPORT_SIZE_ICONS,
  TRANSPORT_SIZE_LIST,
  translations,
} from '../i18n/translations';
import { api } from '../services/api';
import { PinCategory, PinPickupMode, PinSummary, TransportSize } from '../types/api';
import { CompressedImage, compressMobilePhoto } from '../utils/imageCompressor';

interface QuickPublishSheetProps {
  coords: { lat: number; lng: number };
  locale: Locale;
  onClose: () => void;
  onCreated: (pin: PinSummary) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function QuickPublishSheet({
  coords,
  locale,
  onClose,
  onCreated,
  onNotify,
}: QuickPublishSheetProps) {
  const t = translations[locale];

  const [category, setCategory] = useState<PinCategory>('sofa');
  const [pickupMode, setPickupMode] = useState<PinPickupMode>('calle');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<CompressedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Campos específicos de modo domicilio
  const [floor, setFloor] = useState('');
  const [hasElevator, setHasElevator] = useState(false);
  const [isDisassembled, setIsDisassembled] = useState(false);
  const [needsHelpCarrying, setNeedsHelpCarrying] = useState(false);
  const [transportSize, setTransportSize] = useState<TransportSize>('coche');
  const [dimensionsApprox, setDimensionsApprox] = useState('');
  const [weightApproxKg, setWeightApproxKg] = useState('');
  const [timeSlots, setTimeSlots] = useState('');

  // Libera la URL temporal de la foto de la memoria del teléfono al cerrar
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCompressing(true);
    try {
      const compressed = await compressMobilePhoto(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPhoto(compressed);
      setPreviewUrl(URL.createObjectURL(compressed.blob));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error procesando foto', true);
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      let photoUrl: string | undefined;
      if (photo) {
        photoUrl = await api.uploadPhoto(photo.blob, photo.contentType);
      }

      const floorNum = floor.trim() !== '' ? parseInt(floor, 10) : undefined;
      const weightNum =
        weightApproxKg.trim() !== '' ? parseInt(weightApproxKg, 10) : undefined;

      const created = await api.createPin({
        lat: coords.lat,
        lng: coords.lng,
        category,
        description: description.trim() || undefined,
        photoUrl,
        pickupMode,
        ...(pickupMode === 'domicilio'
          ? {
              homeLogistics: {
                floorNumber: Number.isFinite(floorNum) ? floorNum : undefined,
                hasElevator,
                isDisassembled,
                needsHelpCarrying,
                transportSize,
                dimensionsApprox: dimensionsApprox.trim() || undefined,
                weightApproxKg: Number.isFinite(weightNum) ? weightNum : undefined,
                timeSlots: timeSlots.trim() || undefined,
              },
            }
          : {}),
      });

      onCreated(created);
      onNotify(t.pinCreatedToast);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al publicar', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />

        <div className="sheet-header">
          <h2>{t.chooseCategory}</h2>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label={t.close}
          >
            ✕
          </button>
        </div>

        <form className="publish-form" onSubmit={handleSubmit}>
          {/* Selector de modo: Calle vs Domicilio */}
          <div className="pickup-mode-selector" role="radiogroup">
            <button
              type="button"
              className={`mode-toggle-btn ${pickupMode === 'calle' ? 'selected' : ''}`}
              onClick={() => setPickupMode('calle')}
            >
              <span>🗑️</span>
              <span>{t.pickupModeStreetShort}</span>
            </button>
            <button
              type="button"
              className={`mode-toggle-btn ${pickupMode === 'domicilio' ? 'selected' : ''}`}
              onClick={() => setPickupMode('domicilio')}
            >
              <span>🏠</span>
              <span>{t.pickupModeHomeShort}</span>
            </button>
          </div>

          <div className="category-grid">
            {PIN_CATEGORY_LIST.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`category-tile ${category === cat ? 'selected' : ''}`}
                onClick={() => setCategory(cat)}
              >
                <span className="tile-emoji" aria-hidden="true">
                  {CATEGORY_ICONS[cat]}
                </span>
                <span className="tile-label">{t.categories[cat]}</span>
              </button>
            ))}
          </div>

          <div className="camera-row">
            <label className="camera-btn">
              <span>
                📷{' '}
                {compressing
                  ? t.compressingPhoto
                  : photo
                  ? `${t.changePhoto} (${Math.round(photo.sizeBytes / 1024)} KB)`
                  : t.takePhoto}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handleFileChange(e)}
                disabled={compressing || submitting}
                hidden
              />
            </label>

            {previewUrl && (
              <img src={previewUrl} alt="Preview" className="camera-thumb" />
            )}
          </div>

          {/* Formulario ampliado de recogida en domicilio */}
          {pickupMode === 'domicilio' && (
            <div className="home-logistics-box">
              <h3 className="home-logistics-title">🏠 {t.homeLogisticsTitle}</h3>

              <div className="approx-notice">
                <span>🛡️</span>
                <span>{t.approximateLocationNotice}</span>
              </div>

              <div className="action-row-split">
                <label className="field" style={{ flex: 1 }}>
                  <span>{t.floorLabel}</span>
                  <input
                    type="number"
                    min={-5}
                    max={100}
                    value={floor}
                    onChange={(e) => setFloor(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <label className="field" style={{ flex: 1 }}>
                  <span>{t.weightApproxLabel}</span>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={weightApproxKg}
                    onChange={(e) => setWeightApproxKg(e.target.value)}
                    placeholder="kg"
                  />
                </label>
              </div>

              <div className="checkbox-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={hasElevator}
                    onChange={(e) => setHasElevator(e.target.checked)}
                  />
                  <span>🛗 {t.hasElevator}</span>
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={isDisassembled}
                    onChange={(e) => setIsDisassembled(e.target.checked)}
                  />
                  <span>🔧 {t.isDisassembled}</span>
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={needsHelpCarrying}
                    onChange={(e) => setNeedsHelpCarrying(e.target.checked)}
                  />
                  <span>👥 {t.needsHelpCarrying}</span>
                </label>
              </div>

              <div className="field">
                <span>{t.transportSizeLabel}</span>
                <div className="transport-grid">
                  {TRANSPORT_SIZE_LIST.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className={`transport-tile ${transportSize === sz ? 'selected' : ''}`}
                      onClick={() => setTransportSize(sz)}
                    >
                      <span className="transport-emoji">
                        {TRANSPORT_SIZE_ICONS[sz]}
                      </span>
                      <span className="transport-name">{t.transportSizes[sz]}</span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="field">
                <span>{t.dimensionsLabel}</span>
                <input
                  type="text"
                  maxLength={100}
                  value={dimensionsApprox}
                  onChange={(e) => setDimensionsApprox(e.target.value)}
                  placeholder={t.dimensionsPlaceholder}
                />
              </label>

              <label className="field">
                <span>{t.timeSlotsLabel}</span>
                <input
                  type="text"
                  maxLength={255}
                  value={timeSlots}
                  onChange={(e) => setTimeSlots(e.target.value)}
                  placeholder={t.timeSlotsPlaceholder}
                />
              </label>
            </div>
          )}

          <label className="field">
            <span>{t.noteOptional}</span>
            <input
              type="text"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.notePlaceholder}
            />
          </label>

          <button
            type="submit"
            className="btn-primary action-full"
            disabled={submitting || compressing}
          >
            {submitting ? t.publishing : `📍 ${t.publishNow}`}
          </button>
        </form>
      </section>
    </div>
  );
}
