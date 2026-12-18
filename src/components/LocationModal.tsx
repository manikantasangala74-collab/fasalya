import { useEffect, useState } from 'react'
import { TRANSLATIONS } from '../i18n/translations'
import type { DeliveryLocation, LanguageCode } from '../types/marketplace'
import { BoltIcon, CheckCircleIcon, CloseIcon, MapPinIcon } from './Icons'
import './LocationModal.css'

interface LocationModalProps {
  locations: DeliveryLocation[]
  selectedLocation: DeliveryLocation
  language: LanguageCode
  onSelectLocation: (location: DeliveryLocation) => void
  onClose: () => void
}

export function LocationModal({
  locations,
  selectedLocation,
  language,
  onSelectLocation,
  onClose,
}: LocationModalProps) {
  const t = TRANSLATIONS[language]
  const [customPincode, setCustomPincode] = useState('')
  const [pincodeError, setPincodeError] = useState<string | null>(null)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const handlePincodeSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = customPincode.trim()
    if (!/^\d{6}$/.test(trimmed)) {
      setPincodeError(t.validation.invalidPincode)
      return
    }

    setPincodeError(null)
    onSelectLocation({
      id: `custom-${trimmed}`,
      area: `PIN ${trimmed}`,
      city: 'FASALYA Zone',
      pincode: trimmed,
      etaMinutes: 20,
      hubName: 'FASALYA Farm Hub',
    })
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="location-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t.selectLocationTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="location-modal__header">
          <div>
            <h2>{t.selectLocationTitle}</h2>
            <p>{t.selectLocationSubtitle}</p>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            aria-label={t.close}
          >
            <CloseIcon className="drawer-close-btn__icon" />
          </button>
        </div>

        <form className="location-pincode-form" onSubmit={handlePincodeSubmit} noValidate>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder={t.pincodePlaceholder}
            value={customPincode}
            onChange={(e) => {
              setCustomPincode(e.target.value)
              setPincodeError(null)
            }}
            aria-label={t.pincodePlaceholder}
          />
          <button type="submit" className="btn btn-primary">
            {t.apply}
          </button>
        </form>

        {pincodeError && (
          <p className="form-error-msg" role="alert" style={{ marginTop: 8 }}>
            {pincodeError}
          </p>
        )}

        <div className="location-list" role="listbox" aria-label={t.selectLocationTitle}>
          {locations.map((loc) => {
            const isSelected = loc.id === selectedLocation.id
            const localizedLoc = t.locationCities[loc.id] ?? {
              area: loc.area,
              city: loc.city,
              hubName: loc.hubName,
            }
            return (
              <button
                key={loc.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`location-option ${isSelected ? 'location-option--active' : ''}`}
                onClick={() => {
                  onSelectLocation(loc)
                  onClose()
                }}
              >
                <div className="location-option__left">
                  <MapPinIcon className="location-option__pin" />
                  <div>
                    <strong>
                      {localizedLoc.area}, {localizedLoc.city}
                    </strong>
                    <span>
                      {localizedLoc.hubName} • {loc.pincode}
                    </span>
                  </div>
                </div>
                <div className="location-option__right">
                  <span className="location-eta-pill">
                    <BoltIcon className="location-eta-pill__icon" />
                    {loc.etaMinutes} {t.mins}
                  </span>
                  {isSelected && <CheckCircleIcon className="location-option__check" />}
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
