import { useEffect, useRef, useState } from 'react'
import { PRODUCT_IMAGE_PRESETS } from '../data/marketplaceData'
import {
  formatLocalizedEtaLabel,
  getLocalizedProduct,
  localizeDefaultToken,
  TRANSLATIONS,
} from '../i18n/translations'
import {
  canManageLiveFarmerProducts,
  deriveAvailabilityFromStock,
  deriveProductListingStatus,
  getLocalizedUnitText,
  parseProductUnit,
  validateFarmerProductInput,
  validateProductImageFile,
  type FarmerProductSavePayload,
} from '../services/farmerProductUtils'
import {
  calculateRealizedFarmerEarnings,
  getNextFarmerFulfillmentStatus,
  type FarmerIncomingOrderGroup,
  type FarmerNextFulfillmentStatus,
} from '../services/orderUtils'
import type {
  AuthenticatedAccountInfo,
  AuthModalMode,
  CategoryId,
  FarmerProfile,
  FarmerVerificationStatus,
  LanguageCode,
  OrderRecord,
  OrderStatus,
  Product,
  ProductUnit,
  UserRole,
} from '../types/marketplace'
import { FarmerOnboardingForm } from './FarmerOnboardingForm'
import { PlusIcon, TrashIcon } from './Icons'
import './FarmerDashboardView.css'

interface FarmerDashboardViewProps {
  products: Product[]
  productsLoading?: boolean
  orders: OrderRecord[]
  incomingOrders?: FarmerIncomingOrderGroup[]
  incomingOrdersLoading?: boolean
  updatingOrderItemId?: string | null
  incomingOrdersError?: string | null
  farmerProfile: FarmerProfile
  authUser: AuthenticatedAccountInfo | null
  authLoading: boolean
  farmerSubmitting?: boolean
  farmerError?: string | null
  farmerSuccess?: string | null
  productSubmitting?: boolean
  productError?: string | null
  allowGuestPreview?: boolean
  language: LanguageCode
  onClearFarmerFeedback?: () => void
  onClearProductFeedback?: () => void
  onSubmitFarmerOnboarding: (next: FarmerProfile) => Promise<boolean | void> | void
  onOpenAuth: (mode: AuthModalMode, role: UserRole) => void
  onSaveProduct: (payload: FarmerProductSavePayload) => Promise<boolean>
  onUpdateStockAndPrice: (
    product: Product,
    updates: { stockQty: number; price: number; isActive?: boolean },
  ) => Promise<boolean>
  onDeleteProduct: (productId: string) => Promise<void> | void
  onUpdateOrderStatus: (orderId: string, nextStatus: OrderStatus) => void
  onUpdateOrderItemStatus?: (
    orderItemId: string,
    nextStatus: FarmerNextFulfillmentStatus,
  ) => Promise<void> | void
}

interface ProductFormState {
  name: string
  category: CategoryId
  unit: ProductUnit
  price: string
  mrp: string
  bulkPrice: string
  minBulkQty: string
  stockQty: string
  harvestDate: string
  harvestWindow: string
  grade: string
  location: string
  description: string
  imageUrl: string
  imagePresetId: string
  isActive: boolean
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  category: 'vegetables',
  unit: 'kg',
  price: '45',
  mrp: '56',
  bulkPrice: '38',
  minBulkQty: '10',
  stockQty: '40',
  harvestDate: '',
  harvestWindow: 'Morning Pick',
  grade: 'Grade A',
  location: '',
  description: '',
  imageUrl: '',
  imagePresetId: PRODUCT_IMAGE_PRESETS[0].id,
  isActive: true,
}

const NEXT_STATUS_KEY: Partial<Record<OrderStatus, OrderStatus>> = {
  confirmed: 'packed',
  packed: 'out-for-delivery',
  'out-for-delivery': 'delivered',
}

interface FarmerInventoryCardProps {
  product: Product
  language: LanguageCode
  isGuestPreview: boolean
  canEditProducts: boolean
  farmerVerificationStatus: FarmerVerificationStatus | null
  busy: boolean
  confirmingDelete: boolean
  onStartEdit: (product: Product) => void
  onUpdateStockAndPrice: (
    product: Product,
    updates: { stockQty: number; price: number; isActive?: boolean },
  ) => Promise<boolean>
  onRequestDelete: (productId: string) => void
  onConfirmDelete: (productId: string) => void
  onCancelDelete: () => void
}

function FarmerInventoryCard({
  product,
  language,
  isGuestPreview,
  canEditProducts,
  farmerVerificationStatus,
  busy,
  confirmingDelete,
  onStartEdit,
  onUpdateStockAndPrice,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: FarmerInventoryCardProps) {
  const t = TRANSLATIONS[language]
  const localized = getLocalizedProduct(product, language)
  const unitText = getLocalizedUnitText(product, t.productUnits)
  const [quickEdits, setQuickEdits] = useState<{ stock?: string; price?: string } | null>(null)
  const [quickError, setQuickError] = useState<string | null>(null)

  const stockValue = quickEdits?.stock ?? String(product.stockKg)
  const priceValue = quickEdits?.price ?? String(product.pricePerKg)

  const listingStatus = deriveProductListingStatus(
    isGuestPreview ? 'approved' : farmerVerificationStatus,
    product.isActive ?? true,
  )

  const handleQuickSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsedPrice = Number(priceValue)
    const parsedStock = Number(stockValue)
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setQuickError(t.validation.invalidProductPrice)
      return
    }
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setQuickError(t.validation.invalidProductStock)
      return
    }
    setQuickError(null)
    const ok = await onUpdateStockAndPrice(product, {
      stockQty: Math.floor(parsedStock),
      price: Number(parsedPrice.toFixed(2)),
    })
    if (ok) {
      setQuickEdits(null)
    }
  }

  return (
    <article className="farmer-item-card">
      <img
        src={product.image}
        alt={localized.name}
        className="farmer-item-card__img"
      />
      <div className="farmer-item-card__body">
        <div className="farmer-item-card__head">
          <div>
            <h3>{localized.name}</h3>
            <span className={`listing-status-badge listing-status-badge--${listingStatus}`}>
              {t.productListingStatuses[listingStatus]}
            </span>
          </div>
          <span
            className={`qstatus qstatus--${
              product.availability === 'in-stock'
                ? 'in'
                : product.availability === 'limited'
                  ? 'low'
                  : 'out'
            }`}
          >
            {product.stockKg} {unitText} • {t.availability[product.availability]}
          </span>
        </div>

        <p className="farmer-item-card__meta">
          ₹{product.pricePerKg} / {unitText} • {t.bulkShort} ₹{product.bulkPricePerKg} / {unitText} (
          {product.minBulkKg}+ {unitText})
        </p>
        <p className="farmer-item-card__loc">
          {product.farmerName} • {localized.location}
          {product.harvestDate ? ` • ${product.harvestDate}` : ''}
        </p>

        {canEditProducts && (
          <form className="farmer-quick-update" onSubmit={(e) => void handleQuickSave(e)} noValidate>
            <label className="farmer-quick-field">
              <span>₹</span>
              <input
                type="number"
                min={1}
                step="0.01"
                disabled={busy}
                aria-label={`${t.labelRetailPrice} (${localized.name})`}
                value={priceValue}
                onChange={(e) => {
                  setQuickError(null)
                  setQuickEdits((prev) => ({ ...(prev ?? {}), price: e.target.value }))
                }}
              />
            </label>
            <label className="farmer-quick-field">
              <span>{unitText}</span>
              <input
                type="number"
                min={0}
                disabled={busy}
                aria-label={`${t.labelStockKg} (${localized.name})`}
                value={stockValue}
                onChange={(e) => {
                  setQuickError(null)
                  setQuickEdits((prev) => ({ ...(prev ?? {}), stock: e.target.value }))
                }}
              />
            </label>
            <button type="submit" className="btn btn-secondary farmer-btn-sm" disabled={busy}>
              {t.quickStockUpdateBtn}
            </button>
          </form>
        )}

        {quickError && (
          <p className="form-error-msg farmer-quick-error" role="alert">
            {quickError}
          </p>
        )}

        <div className="farmer-item-card__actions">
          {canEditProducts && (
            <button
              type="button"
              className="btn btn-secondary farmer-btn-sm"
              disabled={busy}
              onClick={() => onStartEdit(product)}
            >
              {t.edit}
            </button>
          )}

          {!isGuestPreview && farmerVerificationStatus === 'approved' && (
            <button
              type="button"
              className="btn btn-secondary farmer-btn-sm"
              disabled={busy}
              onClick={() =>
                void onUpdateStockAndPrice(product, {
                  stockQty: product.stockKg,
                  price: product.pricePerKg,
                  isActive: !(product.isActive ?? true),
                })
              }
            >
              {product.isActive ?? true
                ? t.pauseListingBtn
                : t.resumeListingBtn}
            </button>
          )}

          {confirmingDelete ? (
            <div className="delete-confirm-group">
              <button
                type="button"
                className="btn btn-accent farmer-btn-sm"
                disabled={busy}
                onClick={() => onConfirmDelete(product.id)}
              >
                {t.confirmDelete}
              </button>
              <button
                type="button"
                className="btn btn-secondary farmer-btn-sm"
                disabled={busy}
                onClick={onCancelDelete}
              >
                {t.cancel}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="farmer-delete-btn"
              disabled={busy}
              onClick={() => onRequestDelete(product.id)}
              aria-label={`${t.delete} ${localized.name}`}
            >
              <TrashIcon className="farmer-delete-btn__icon" />
              {t.delete}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

export function FarmerDashboardView({
  products,
  productsLoading = false,
  orders,
  incomingOrders = [],
  incomingOrdersLoading = false,
  updatingOrderItemId = null,
  incomingOrdersError = null,
  farmerProfile,
  authUser,
  authLoading,
  farmerSubmitting = false,
  farmerError = null,
  farmerSuccess = null,
  productSubmitting = false,
  productError = null,
  allowGuestPreview = false,
  language,
  onClearFarmerFeedback,
  onClearProductFeedback,
  onSubmitFarmerOnboarding,
  onOpenAuth,
  onSaveProduct,
  onUpdateStockAndPrice,
  onDeleteProduct,
  onUpdateOrderStatus,
  onUpdateOrderItemStatus,
}: FarmerDashboardViewProps) {
  const t = TRANSLATIONS[language]
  const [activeSubTab, setActiveSubTab] = useState<'listings' | 'orders'>('listings')
  const [isEditingFarmDetails, setIsEditingFarmDetails] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [formState, setFormState] = useState<ProductFormState>({
    ...EMPTY_FORM,
    location:
      [farmerProfile.village, farmerProfile.district, farmerProfile.state]
        .filter(Boolean)
        .join(', ') || 'Nashik, MH',
  })
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null)
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null)
  const localPreviewRef = useRef<string | null>(null)
  const productFormRef = useRef<HTMLFormElement | null>(null)
  const productNameInputRef = useRef<HTMLInputElement | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const revokePreviewUrl = () => {
    if (localPreviewRef.current) {
      URL.revokeObjectURL(localPreviewRef.current)
      localPreviewRef.current = null
    }
    setLocalPreviewUrl(null)
  }

  useEffect(() => {
    return () => {
      if (localPreviewRef.current) {
        URL.revokeObjectURL(localPreviewRef.current)
      }
    }
  }, [])

  const isGuestPreview = allowGuestPreview && !authUser && !authLoading
  const isLiveFarmerMode = Boolean(authUser?.hasFarmerProfile)
  const farmerVerificationStatus: FarmerVerificationStatus | null = authUser?.hasFarmerProfile
    ? (authUser.farmerVerificationStatus ?? 'pending')
    : null
  const isVerifiedLiveFarmer = canManageLiveFarmerProducts(authUser)
  const canManageProducts = isGuestPreview || isVerifiedLiveFarmer

  const totalStockKg = products.reduce((sum, item) => sum + item.stockKg, 0)
  const activeCount = products.filter(
    (p) => (p.isActive ?? true) && p.availability !== 'out-of-stock',
  ).length
  const openOrdersCount = isLiveFarmerMode
    ? incomingOrders.filter(
        (o) => o.orderStatus !== 'delivered' && o.orderStatus !== 'cancelled',
      ).length
    : orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length
  const sampleGrossRevenue = orders.reduce((sum, o) => sum + o.totalAmount, 0)
  const liveFarmerRevenue = calculateRealizedFarmerEarnings(incomingOrders)
  const incomingOrderTabCount = isLiveFarmerMode ? incomingOrders.length : orders.length

  const locationSummary = [
    farmerProfile.village,
    farmerProfile.district,
    farmerProfile.state,
  ]
    .filter(Boolean)
    .join(', ')

  const handleEditFarmSubmit = async (next: FarmerProfile) => {
    const result = await onSubmitFarmerOnboarding(next)
    if (result !== false) {
      setIsEditingFarmDetails(false)
    }
    return result
  }

  const focusProductForm = () => {
    window.setTimeout(() => {
      productFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      productNameInputRef.current?.focus()
    }, 30)
  }

  const openNewForm = () => {
    if (!canManageProducts) return
    revokePreviewUrl()
    setSelectedImageFile(null)
    setEditingProduct(null)
    setFormError(null)
    onClearProductFeedback?.()
    setActiveSubTab('listings')
    setFormState({
      ...EMPTY_FORM,
      harvestWindow: localizeDefaultToken('Morning Pick', language),
      grade: localizeDefaultToken('Grade A', language),
      location: locationSummary || 'Nashik, MH',
      imageUrl: isGuestPreview ? PRODUCT_IMAGE_PRESETS[0].image : '',
    })
    setIsFormOpen(true)
    focusProductForm()
  }

  const openEditForm = (product: Product) => {
    if (!canManageProducts) return
    revokePreviewUrl()
    setSelectedImageFile(null)
    const localized = getLocalizedProduct(product, language)
    const preset =
      PRODUCT_IMAGE_PRESETS.find((p) => p.image === product.image) ??
      PRODUCT_IMAGE_PRESETS[0]
    setEditingProduct(product)
    setFormError(null)
    onClearProductFeedback?.()
    setActiveSubTab('listings')
    setFormState({
      name: localized.name,
      category: product.category,
      unit: product.unit ?? parseProductUnit(product.unitLabel),
      price: String(product.pricePerKg),
      mrp: String(product.mrpPerKg),
      bulkPrice: String(product.bulkPricePerKg),
      minBulkQty: String(product.minBulkKg),
      stockQty: String(product.stockKg),
      harvestDate: product.harvestDate ?? '',
      harvestWindow: localized.harvestWindow,
      grade: localized.grade,
      location: localized.location,
      description: localized.description,
      imageUrl: product.image,
      imagePresetId: preset.id,
      isActive: product.isActive ?? true,
    })
    setIsFormOpen(true)
    focusProductForm()
  }

  const handleCloseForm = () => {
    revokePreviewUrl()
    setSelectedImageFile(null)
    setIsFormOpen(false)
    setEditingProduct(null)
    setFormError(null)
    onClearProductFeedback?.()
  }

  const handleImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    setFormError(null)
    onClearProductFeedback?.()

    if (!file) {
      revokePreviewUrl()
      setSelectedImageFile(null)
      return
    }

    const issue = validateProductImageFile(file)
    if (issue) {
      revokePreviewUrl()
      setSelectedImageFile(null)
      setFormError(t.validation.invalidImageFile)
      event.target.value = ''
      return
    }

    revokePreviewUrl()
    const nextUrl = URL.createObjectURL(file)
    localPreviewRef.current = nextUrl
    setLocalPreviewUrl(nextUrl)
    setSelectedImageFile(file)
  }

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canManageProducts) return
    onClearProductFeedback?.()

    const parsedPrice = Number(formState.price)
    const parsedMrp = formState.mrp.trim() ? Number(formState.mrp) : parsedPrice
    const parsedBulk = formState.bulkPrice.trim()
      ? Number(formState.bulkPrice)
      : Math.max(1, Number((parsedPrice * 0.85).toFixed(2)))
    const parsedMinBulk = Math.max(1, Math.floor(Number(formState.minBulkQty) || 10))
    const parsedStock = Number(formState.stockQty)

    const fallbackGuestImage = isGuestPreview
      ? (PRODUCT_IMAGE_PRESETS.find((p) => p.id === formState.imagePresetId)?.image ??
        PRODUCT_IMAGE_PRESETS[0].image)
      : ''
    const resolvedPreviewImage = selectedImageFile
      ? 'pending-upload'
      : formState.imageUrl.trim() || fallbackGuestImage

    const validationIssue = validateFarmerProductInput({
      name: formState.name,
      location: formState.location,
      price: parsedPrice,
      stockQty: parsedStock,
      imageUrl: resolvedPreviewImage,
    })

    if (validationIssue === 'name') {
      setFormError(t.validation.requiredProductName)
      return
    }
    if (validationIssue === 'location') {
      setFormError(t.validation.requiredProductLocation)
      return
    }
    if (validationIssue === 'price') {
      setFormError(t.validation.invalidProductPrice)
      return
    }
    if (validationIssue === 'stock') {
      setFormError(t.validation.invalidProductStock)
      return
    }
    if (validationIssue === 'image') {
      setFormError(t.validation.requiredProductImage)
      return
    }

    setFormError(null)

    const saved = await onSaveProduct({
      productId: editingProduct?.id,
      previousImageUrl: editingProduct?.image,
      imageFile: selectedImageFile,
      input: {
        name: formState.name.trim(),
        category: formState.category,
        description: formState.description.trim(),
        price: parsedPrice,
        mrp: Number.isFinite(parsedMrp) && parsedMrp >= parsedPrice ? parsedMrp : parsedPrice,
        bulkPrice: Number.isFinite(parsedBulk) && parsedBulk > 0 ? parsedBulk : parsedPrice,
        minBulkQty: parsedMinBulk,
        unit: formState.unit,
        stockQty: Math.floor(parsedStock),
        harvestDate: formState.harvestDate || null,
        harvestWindow: formState.harvestWindow.trim() || 'Fresh Harvest',
        grade: formState.grade.trim() || 'Grade A',
        location: formState.location.trim(),
        imageUrl: selectedImageFile
          ? undefined
          : formState.imageUrl.trim() || fallbackGuestImage,
        isActive: formState.isActive,
      },
    })

    if (saved) {
      handleCloseForm()
    }
  }

  const derivedStockQty = Math.max(0, Math.floor(Number(formState.stockQty) || 0))
  const derivedPreviewAvailability = deriveAvailabilityFromStock(derivedStockQty)
  const previewThumbnailUrl =
    localPreviewUrl ||
    formState.imageUrl ||
    (isGuestPreview
      ? PRODUCT_IMAGE_PRESETS.find((p) => p.id === formState.imagePresetId)?.image
      : '')

  return (
    <section className="farmer-dash" id="farmer-dashboard">
      <div className="container">
        <div className="farmer-dash__header">
          <div>
            <span className="section-kicker">{t.farmerEyebrow}</span>
            <h1>
              {farmerProfile.farmName
                ? `${farmerProfile.farmName} ${t.dashboardSuffix}`
                : t.farmerOnboardingTitle}
            </h1>
            <p>
              {t.growerLabel} <strong>{farmerProfile.farmerName || authUser?.fullName}</strong>
              {locationSummary ? ` • ${locationSummary}` : ''}
              {farmerProfile.fpoMemberId ? ` • ${t.idLabel} ${farmerProfile.fpoMemberId}` : ''}
            </p>
          </div>

          {canManageProducts && (
            <button
              type="button"
              className="btn btn-primary"
              aria-expanded={isFormOpen}
              onClick={openNewForm}
              disabled={productSubmitting}
            >
              <PlusIcon className="farmer-dash__add-icon" />
              {t.uploadProduceBtn}
            </button>
          )}
        </div>

        {isFormOpen && canManageProducts && (
          <form
            ref={productFormRef}
            className="farmer-form-card"
            onSubmit={(e) => void handleFormSubmit(e)}
            noValidate
          >
            <div className="farmer-form-card__top">
              <h2>{editingProduct ? t.formEditTitle : t.formUploadTitle}</h2>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={productSubmitting}
                onClick={handleCloseForm}
              >
                {t.cancel}
              </button>
            </div>

            <div className="farmer-form-grid">
              <label className="form-field">
                <span>{t.labelProductName} *</span>
                <input
                  ref={productNameInputRef}
                  type="text"
                  required
                  disabled={productSubmitting}
                  placeholder={t.placeholderProductName}
                  value={formState.name}
                  onChange={(e) => {
                    setFormState({ ...formState, name: e.target.value })
                    setFormError(null)
                    onClearProductFeedback?.()
                  }}
                />
              </label>

              <label className="form-field">
                <span>{t.labelCategory} *</span>
                <select
                  disabled={productSubmitting}
                  value={formState.category}
                  onChange={(e) =>
                    setFormState({ ...formState, category: e.target.value as CategoryId })
                  }
                >
                  <option value="vegetables">{t.freshVegetables}</option>
                  <option value="fruits">{t.freshFruits}</option>
                  <option value="grains">{t.cropsCategoryOption}</option>
                </select>
              </label>

              <label className="form-field">
                <span>{t.labelUnit} *</span>
                <select
                  disabled={productSubmitting}
                  value={formState.unit}
                  onChange={(e) =>
                    setFormState({ ...formState, unit: e.target.value as ProductUnit })
                  }
                >
                  <option value="kg">{t.productUnits.kg}</option>
                  <option value="gram">{t.productUnits.gram}</option>
                  <option value="quintal">{t.productUnits.quintal}</option>
                  <option value="piece">{t.productUnits.piece}</option>
                </select>
              </label>

              <label className="form-field">
                <span>
                  {t.labelRetailPrice.replace(/\s*\([^)]*\)\s*$/, '')} (₹ /{' '}
                  {t.productUnits[formState.unit]}) *
                </span>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  disabled={productSubmitting}
                  value={formState.price}
                  onChange={(e) => {
                    setFormState({ ...formState, price: e.target.value })
                    setFormError(null)
                  }}
                />
              </label>

              <label className="form-field">
                <span>
                  {t.labelStockKg.replace(/\s*\([^)]*\)\s*$/, '')} (
                  {t.productUnits[formState.unit]}) *
                </span>
                <input
                  type="number"
                  min={0}
                  required
                  disabled={productSubmitting}
                  value={formState.stockQty}
                  onChange={(e) => {
                    setFormState({ ...formState, stockQty: e.target.value })
                    setFormError(null)
                  }}
                />
              </label>

              <label className="form-field">
                <span>{t.labelAvailability}</span>
                <input
                  type="text"
                  readOnly
                  value={t.availability[derivedPreviewAvailability]}
                />
              </label>

              <label className="form-field">
                <span>{t.labelMrp}</span>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  disabled={productSubmitting}
                  value={formState.mrp}
                  onChange={(e) => setFormState({ ...formState, mrp: e.target.value })}
                />
              </label>

              <label className="form-field">
                <span>{t.labelBulkPrice}</span>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  disabled={productSubmitting}
                  value={formState.bulkPrice}
                  onChange={(e) =>
                    setFormState({ ...formState, bulkPrice: e.target.value })
                  }
                />
              </label>

              <label className="form-field">
                <span>{t.labelMinBulk}</span>
                <input
                  type="number"
                  min={1}
                  disabled={productSubmitting}
                  value={formState.minBulkQty}
                  onChange={(e) => setFormState({ ...formState, minBulkQty: e.target.value })}
                />
              </label>

              <label className="form-field">
                <span>{t.labelHarvestDate}</span>
                <input
                  type="date"
                  disabled={productSubmitting}
                  value={formState.harvestDate}
                  onChange={(e) => setFormState({ ...formState, harvestDate: e.target.value })}
                />
              </label>

              <label className="form-field">
                <span>{t.labelFarmLocation} *</span>
                <input
                  type="text"
                  required
                  disabled={productSubmitting}
                  value={formState.location}
                  onChange={(e) => {
                    setFormState({ ...formState, location: e.target.value })
                    setFormError(null)
                  }}
                />
              </label>

              <label className="form-field">
                <span>{t.labelHarvestWindow}</span>
                <input
                  type="text"
                  disabled={productSubmitting}
                  value={formState.harvestWindow}
                  onChange={(e) => setFormState({ ...formState, harvestWindow: e.target.value })}
                />
              </label>
            </div>

            <div className="farmer-image-upload-row">
              <div className="farmer-image-upload-control">
                <label className="form-field">
                  <span>{t.labelProductImageUpload} *</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={productSubmitting}
                    onChange={handleImageFileChange}
                  />
                </label>
                <small>{t.uploadImageHint}</small>
                {isGuestPreview && (
                  <label className="form-field farmer-preset-fallback">
                    <span>{t.labelImagePreset}</span>
                    <select
                      value={formState.imagePresetId}
                      disabled={productSubmitting}
                      onChange={(e) =>
                        setFormState({ ...formState, imagePresetId: e.target.value })
                      }
                    >
                      {PRODUCT_IMAGE_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {t.imagePresetLabels[preset.id] ?? preset.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {previewThumbnailUrl && (
                <div className="farmer-image-preview">
                  <img src={previewThumbnailUrl} alt={formState.name || 'Preview'} />
                </div>
              )}
            </div>

            <label className="form-field farmer-form-desc">
              <span>{t.labelDescription}</span>
              <textarea
                rows={3}
                disabled={productSubmitting}
                value={formState.description}
                onChange={(e) => setFormState({ ...formState, description: e.target.value })}
              />
            </label>

            {!isGuestPreview && farmerVerificationStatus === 'approved' && (
              <label className="farmer-active-toggle">
                <input
                  type="checkbox"
                  disabled={productSubmitting}
                  checked={formState.isActive}
                  onChange={(e) =>
                    setFormState({ ...formState, isActive: e.target.checked })
                  }
                />
                <span>{t.labelActiveListing}</span>
              </label>
            )}

            {(formError || productError) && (
              <p className="form-error-msg farmer-form-error" role="alert">
                {formError ?? productError}
              </p>
            )}

            <div className="farmer-form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={productSubmitting}
                onClick={handleCloseForm}
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={productSubmitting}
              >
                {productSubmitting
                  ? t.authSubmitting
                  : editingProduct
                    ? t.btnSaveChanges
                    : t.btnPublishListing}
              </button>
            </div>
          </form>
        )}

        {!authUser && !authLoading && (
          <div className="farmer-onboarding-card farmer-onboarding-card--prompt">
            <div>
              <h2>{t.farmerSignInPromptTitle}</h2>
              <p>{t.farmerSignInPromptDesc}</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onOpenAuth('login', 'farmer')}
            >
              {t.farmerSignInCta}
            </button>
          </div>
        )}

        {authUser && !authUser.hasFarmerProfile && (
          <div className="farmer-onboarding-card">
            <div className="farmer-onboarding-card__header">
              <div>
                <h2>{t.farmerOnboardingTitle}</h2>
                <p>{t.farmerOnboardingSubtitle}</p>
              </div>
            </div>

            <FarmerOnboardingForm
              key={`${authUser.userId}-register`}
              mode="register"
              initialProfile={farmerProfile}
              language={language}
              submitting={farmerSubmitting}
              submitError={farmerError}
              submitSuccess={farmerSuccess}
              onClearFeedback={onClearFarmerFeedback}
              onSubmit={onSubmitFarmerOnboarding}
            />
          </div>
        )}

        {authUser?.hasFarmerProfile && farmerVerificationStatus && (
          <div className="farmer-profile-panel">
            <div className="farmer-profile-panel__top">
              <div>
                <div className="farmer-profile-panel__title-row">
                  <h2>{t.farmerProfileCardTitle}</h2>
                  <span
                    className={`verification-badge verification-badge--${farmerVerificationStatus}`}
                  >
                    {t.farmerVerificationLabels[farmerVerificationStatus]}
                  </span>
                </div>
                <dl className="farmer-profile-panel__meta">
                  <div>
                    <dt>{t.labelFarmerName}</dt>
                    <dd>{farmerProfile.farmerName}</dd>
                  </div>
                  <div>
                    <dt>{t.labelFarmOrFpoName}</dt>
                    <dd>{farmerProfile.farmName}</dd>
                  </div>
                  <div>
                    <dt>{t.labelContactPhone}</dt>
                    <dd>{farmerProfile.phone}</dd>
                  </div>
                  {farmerProfile.village && (
                    <div>
                      <dt>{t.labelVillage}</dt>
                      <dd>{farmerProfile.village}</dd>
                    </div>
                  )}
                  <div>
                    <dt>{t.labelDistrict}</dt>
                    <dd>
                      {farmerProfile.district}, {farmerProfile.state}
                    </dd>
                  </div>
                  {farmerProfile.primaryCrops && (
                    <div>
                      <dt>{t.labelFarmDetails}</dt>
                      <dd>{farmerProfile.primaryCrops}</dd>
                    </div>
                  )}
                  {farmerProfile.fpoMemberId && (
                    <div>
                      <dt>{t.labelFpoId}</dt>
                      <dd>{farmerProfile.fpoMemberId}</dd>
                    </div>
                  )}
                </dl>
              </div>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  onClearFarmerFeedback?.()
                  setIsEditingFarmDetails((prev) => !prev)
                }}
              >
                {isEditingFarmDetails ? t.cancel : t.btnEditFarmerDetails}
              </button>
            </div>

            <div
              className={`verification-banner verification-banner--${farmerVerificationStatus}`}
              role="status"
            >
              <strong>
                {farmerVerificationStatus === 'approved'
                  ? t.farmerApprovedBannerTitle
                  : farmerVerificationStatus === 'rejected'
                    ? t.farmerRejectedBannerTitle
                    : t.farmerPendingBannerTitle}
              </strong>
              <p>
                {farmerVerificationStatus === 'approved'
                  ? t.farmerApprovedBannerDesc
                  : farmerVerificationStatus === 'rejected'
                    ? t.farmerProductRejectedNotice
                    : t.farmerProductPendingNotice}
              </p>
              {farmerVerificationStatus === 'rejected' &&
                authUser?.farmerRejectionReason && (
                  <p className="verification-banner__reason">
                    <strong>{t.adminRejectionReasonLabel}:</strong>{' '}
                    {authUser.farmerRejectionReason}
                  </p>
                )}
            </div>

            {farmerSuccess && !isEditingFarmDetails && (
              <p className="form-success-msg farmer-profile-panel__feedback" role="status">
                {farmerSuccess}
              </p>
            )}

            {isEditingFarmDetails && (
              <div className="farmer-profile-panel__editor">
                <FarmerOnboardingForm
                  key={`${authUser.userId}-edit`}
                  mode="update"
                  initialProfile={farmerProfile}
                  language={language}
                  submitting={farmerSubmitting}
                  submitError={farmerError}
                  submitSuccess={farmerSuccess}
                  onClearFeedback={onClearFarmerFeedback}
                  onCancel={() => {
                    onClearFarmerFeedback?.()
                    setIsEditingFarmDetails(false)
                  }}
                  onSubmit={handleEditFarmSubmit}
                />
              </div>
            )}
          </div>
        )}

        {!authUser && !authLoading && !isGuestPreview ? null : (
          <>
        <div className="farmer-kpis">
          <div className="farmer-kpi-card">
            <span>{t.kpiActiveListings}</span>
            <strong>{activeCount}</strong>
            <small>
              {products.length} {t.kpiCatalogItemsSuffix}
            </small>
          </div>
          <div className="farmer-kpi-card">
            <span>{t.kpiAvailableStock}</span>
            <strong>
              {totalStockKg} {t.kg}
            </strong>
            <small>{t.kpiLiveState}</small>
          </div>
          <div className="farmer-kpi-card">
            <span>{t.kpiOpenOrders}</span>
            <strong>{openOrdersCount}</strong>
            <small>{t.kpiBuyerTypes}</small>
          </div>
          <div className="farmer-kpi-card farmer-kpi-card--highlight">
            <span>{isLiveFarmerMode ? t.farmerRevenueLabel : t.kpiSampleVolume}</span>
            <strong>₹{isLiveFarmerMode ? liveFarmerRevenue : sampleGrossRevenue}</strong>
            <small>
              {isLiveFarmerMode
                ? farmerProfile.farmName || t.farmerProfileCardTitle
                : t.kpiPreviewMetric}
            </small>
          </div>
        </div>

        <div className="farmer-dash__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'listings'}
            className={`qcom-tab ${activeSubTab === 'listings' ? 'qcom-tab--active' : ''}`}
            onClick={() => setActiveSubTab('listings')}
          >
            {t.tabProduceListings} ({products.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'orders'}
            className={`qcom-tab ${activeSubTab === 'orders' ? 'qcom-tab--active' : ''}`}
            onClick={() => setActiveSubTab('orders')}
          >
            {t.tabIncomingOrders} ({incomingOrderTabCount})
          </button>
        </div>

        {!isFormOpen && productError && (
          <p className="form-error-msg farmer-dashboard-error" role="alert">
            {productError}
          </p>
        )}

        {activeSubTab === 'listings' ? (
          authUser && !authUser.hasFarmerProfile ? (
            <div className="farmer-empty-card">
              <p>{t.farmerRegistrationRequiredListings}</p>
            </div>
          ) : productsLoading ? (
            <div className="farmer-empty-card">
              <p>{t.authSubmitting}</p>
            </div>
          ) : products.length === 0 ? (
            <div className="farmer-empty-card">
              <h3>
                {!canManageProducts && isLiveFarmerMode
                  ? farmerVerificationStatus === 'rejected'
                    ? t.farmerRejectedBannerTitle
                    : t.farmerPendingBannerTitle
                  : t.emptyFarmerListingsTitle}
              </h3>
              <p>
                {!canManageProducts && isLiveFarmerMode
                  ? farmerVerificationStatus === 'rejected'
                    ? t.farmerProductRejectedNotice
                    : t.farmerProductPendingNotice
                  : t.emptyFarmerListingsDesc}
              </p>
              {!canManageProducts &&
                isLiveFarmerMode &&
                farmerVerificationStatus === 'rejected' &&
                authUser?.farmerRejectionReason && (
                  <p className="verification-banner__reason">
                    <strong>{t.adminRejectionReasonLabel}:</strong>{' '}
                    {authUser.farmerRejectionReason}
                  </p>
                )}
              {canManageProducts && (
                <button type="button" className="btn btn-primary" onClick={openNewForm}>
                  <PlusIcon className="farmer-dash__add-icon" />
                  {t.uploadProduceBtn}
                </button>
              )}
            </div>
          ) : (
            <div className="farmer-inventory-grid">
              {products.map((product) => (
                <FarmerInventoryCard
                  key={product.id}
                  product={product}
                  language={language}
                  isGuestPreview={isGuestPreview}
                  canEditProducts={canManageProducts}
                  farmerVerificationStatus={farmerVerificationStatus}
                  busy={productSubmitting}
                  confirmingDelete={confirmDeleteId === product.id}
                  onStartEdit={openEditForm}
                  onUpdateStockAndPrice={onUpdateStockAndPrice}
                  onRequestDelete={setConfirmDeleteId}
                  onConfirmDelete={(id) => {
                    void onDeleteProduct(id)
                    setConfirmDeleteId(null)
                  }}
                  onCancelDelete={() => setConfirmDeleteId(null)}
                />
              ))}
            </div>
          )
        ) : isLiveFarmerMode ? (
          <div className="farmer-orders-list">
            {incomingOrdersError && (
              <p className="form-error-msg" role="alert">
                {incomingOrdersError}
              </p>
            )}

            {incomingOrdersLoading ? (
              <div className="farmer-empty-card">
                <p>{t.authSubmitting}</p>
              </div>
            ) : incomingOrders.length === 0 ? (
              <div className="farmer-empty-card">
                <h3>{t.farmerEmptyOrdersTitle}</h3>
                <p>{t.farmerEmptyOrdersDesc}</p>
              </div>
            ) : (
              incomingOrders.map((group) => (
                <article key={group.orderId} className="farmer-order-card">
                  <div className="farmer-order-card__top">
                    <div>
                      <strong>
                        {group.orderNumber} — {group.buyerName}
                      </strong>
                      <p>
                        {new Date(group.createdAt).toLocaleString()} • {group.deliveryAddressSnapshot}
                        {group.buyerPhone ? ` • ${group.buyerPhone}` : ''}
                      </p>
                      {group.notes && <p className="farmer-order-card__notes">{group.notes}</p>}
                    </div>
                    <div className="farmer-order-card__badges">
                      <span className="order-segment-badge">
                        {t.segments[group.buyerSegment]}
                      </span>
                      <span
                        className={`order-status-pill order-status-pill--${group.orderStatus}`}
                      >
                        {t.orderStatuses[group.orderStatus]}
                      </span>
                      <span className="farmer-cod-badge">{t.codBadgeShort}</span>
                      <span
                        className={`farmer-payment-pill farmer-payment-pill--${group.paymentStatus}`}
                      >
                        {t.paymentStatusLabel}: {t.paymentStatuses[group.paymentStatus]}
                      </span>
                    </div>
                  </div>

                  <div className="farmer-incoming-items">
                    {group.items.map((item) => {
                      const nextStatus =
                        group.orderStatus === 'cancelled'
                          ? null
                          : getNextFarmerFulfillmentStatus(item.itemStatus)
                      const nextLabel =
                        nextStatus === 'packed'
                          ? t.nextStatusActions.confirmed
                          : nextStatus === 'out-for-delivery'
                            ? t.nextStatusActions.packed
                            : nextStatus === 'delivered'
                              ? t.nextStatusActions['out-for-delivery']
                              : null
                      const isUpdatingItem = updatingOrderItemId === item.id

                      return (
                        <div key={item.id} className="farmer-incoming-item-row">
                          <div className="farmer-incoming-item-row__info">
                            <strong>{item.productName}</strong>
                            <span>
                              {item.quantityKg} {t.kg} × ₹{item.unitPricePerKg} = ₹{item.lineTotal} (
                              {item.pricingTier === 'wholesale' ? t.wholesaleTag : t.retailTag})
                            </span>
                          </div>

                          <div className="farmer-incoming-item-row__actions">
                            <span
                              className={`order-status-pill order-status-pill--${item.itemStatus}`}
                            >
                              {t.orderStatuses[item.itemStatus]}
                            </span>

                            {nextStatus && nextLabel ? (
                              <button
                                type="button"
                                className="btn btn-primary farmer-btn-sm"
                                disabled={isUpdatingItem}
                                onClick={() =>
                                  void onUpdateOrderItemStatus?.(item.id, nextStatus)
                                }
                              >
                                {isUpdatingItem ? t.authSubmitting : nextLabel}
                              </button>
                            ) : item.itemStatus === 'delivered' ? (
                              <span className="farmer-order-done">{t.completedLabel}</span>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="farmer-order-card__bottom">
                    <strong>
                      {t.farmerRevenueLabel}: ₹{group.farmerSubtotal}
                    </strong>
                    {group.etaLabel && (
                      <span>{formatLocalizedEtaLabel(group.etaLabel, language)}</span>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>
        ) : authUser && !authUser.hasFarmerProfile ? (
          <div className="farmer-empty-card">
            <p>{t.farmerRegistrationRequiredListings}</p>
          </div>
        ) : (
          <div className="farmer-orders-list">
            {orders.map((order) => {
              const nextStatus = NEXT_STATUS_KEY[order.status]
              const nextLabel =
                order.status === 'confirmed'
                  ? t.nextStatusActions.confirmed
                  : order.status === 'packed'
                    ? t.nextStatusActions.packed
                    : order.status === 'out-for-delivery'
                      ? t.nextStatusActions['out-for-delivery']
                      : null

              const previewPaymentStatus =
                order.paymentStatus ??
                (order.isSamplePreview && order.status === 'delivered'
                  ? 'paid'
                  : 'pending')

              return (
                <article key={order.id} className="farmer-order-card">
                  <div className="farmer-order-card__top">
                    <div>
                      <strong>
                        {order.id} — {order.buyerName}
                      </strong>
                      <p>
                        {order.createdAt} • {order.deliveryAddress}
                      </p>
                    </div>
                    <div className="farmer-order-card__badges">
                      <span className="order-segment-badge">
                        {t.orderStatuses[order.status]}
                      </span>
                      <span className="farmer-cod-badge">{t.codBadgeShort}</span>
                      <span
                        className={`farmer-payment-pill farmer-payment-pill--${previewPaymentStatus}`}
                      >
                        {t.paymentStatusLabel}: {t.paymentStatuses[previewPaymentStatus]}
                      </span>
                    </div>
                  </div>

                  <div className="farmer-order-card__items">
                    {order.items.map((item) => (
                      <span key={item.productId} className="farmer-order-chip">
                        {t.products[item.productId]?.name ?? item.name} ({item.quantityKg}{' '}
                        {t.kg})
                      </span>
                    ))}
                  </div>

                  <div className="farmer-order-card__bottom">
                    <strong>
                      {t.orderTotalLabel} ₹{order.totalAmount}
                    </strong>
                    {nextStatus && nextLabel ? (
                      <button
                        type="button"
                        className="btn btn-primary farmer-btn-sm"
                        onClick={() => onUpdateOrderStatus(order.id, nextStatus)}
                      >
                        {nextLabel}
                      </button>
                    ) : (
                      <span className="farmer-order-done">{t.completedLabel}</span>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
          </>
        )}
      </div>
    </section>
  )
}
