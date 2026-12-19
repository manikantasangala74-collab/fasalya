import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { BottomNav } from './components/BottomNav'
import type { CheckoutConfirmDetails } from './components/CartDrawer'
import { Categories } from './components/Categories'
import { ContactSection } from './components/ContactSection'
import { FarmerPromotion } from './components/FarmerPromotion'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { Hero } from './components/Hero'
import { HowItWorks } from './components/HowItWorks'
import { CheckCircleIcon } from './components/Icons'
import { Marketplace } from './components/Marketplace'
import { NotificationCentre } from './components/NotificationCentre'
import { PageLoadingFallback } from './components/PageLoadingFallback'
import { ViewErrorBoundary } from './components/ViewErrorBoundary'
import { WhyFasalya } from './components/WhyFasalya'

const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({
    default: m.AdminDashboardView,
  })),
)
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({
    default: m.AuthModal,
  })),
)
const BulkProcurementView = lazy(() =>
  import('./components/BulkProcurementView').then((m) => ({
    default: m.BulkProcurementView,
  })),
)
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({
    default: m.CartDrawer,
  })),
)
const FarmerDashboardView = lazy(() =>
  import('./components/FarmerDashboardView').then((m) => ({
    default: m.FarmerDashboardView,
  })),
)
const LocationModal = lazy(() =>
  import('./components/LocationModal').then((m) => ({
    default: m.LocationModal,
  })),
)
const OrdersView = lazy(() =>
  import('./components/OrdersView').then((m) => ({
    default: m.OrdersView,
  })),
)
const ProductDetailModal = lazy(() =>
  import('./components/ProductDetailModal').then((m) => ({
    default: m.ProductDetailModal,
  })),
)
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({
    default: m.ProfileView,
  })),
)
const LegalView = lazy(() =>
  import('./components/LegalView').then((m) => ({
    default: m.LegalView,
  })),
)
const NotFoundView = lazy(() =>
  import('./components/NotFoundView').then((m) => ({
    default: m.NotFoundView,
  })),
)
import {
  CATEGORIES,
  DELIVERY_LOCATIONS,
  HOW_IT_WORKS_STEPS,
  VALUE_PILLARS,
} from './data/marketplaceData'
import {
  getInitialLanguage,
  getLocalizedProduct,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  TRANSLATIONS,
} from './i18n/translations'
import { adminInquiryService } from './services/adminInquiryService'
import { adminVerificationService } from './services/adminVerificationService'
import {
  isAuthorizedAdminUser,
  type VerificationDecision,
} from './services/adminVerificationUtils'
import {
  deliveryAddressService,
  type DeliveryAddressInput,
  type DeliveryAddressRecord,
} from './services/deliveryAddressService'
import { formatDeliveryAddressSnapshot } from './services/deliveryAddressUtils'
import {
  normalizeVerificationStatus,
  splitVillageAndDistrict,
  submitFarmerOnboarding,
} from './services/farmerOnboardingService'
import {
  farmerProductService,
  type FarmerProductInput,
} from './services/farmerProductService'
import {
  canManageLiveFarmerProducts,
  deriveAvailabilityFromStock,
  formatUnitLabel,
  type FarmerProductSavePayload,
} from './services/farmerProductUtils'
import {
  evaluateBulkProcurementEligibility,
  evaluateWholesaleLotEligibility,
} from './services/inquiryCore'
import {
  inquiryService,
  type BulkInquiryRecord,
} from './services/inquiryService'
import { marketplaceSampleService } from './services/marketplaceService'
import {
  emailConsentService,
  isEmailConsentError,
} from './services/emailConsentService'
import { subscribeToUserNotifications } from './services/notificationRealtime'
import {
  DEFAULT_NOTIFICATION_PAGE_SIZE,
  isNotificationServiceError,
  MAX_NOTIFICATION_PAGE_SIZE,
  notificationService,
} from './services/notificationService'
import {
  appendNotificationPageItems,
  markAllLocalNotificationsRead,
  mergeNotificationRecord,
} from './services/notificationUtils'
import {
  orderService,
  type BuyerOrderRecord,
  type FarmerIncomingOrderGroup,
  type FarmerNextFulfillmentStatus,
} from './services/orderService'
import {
  isSamplePreviewProduct,
  partitionCartItemsForLiveCheckout,
  resolveEffectiveBuyerSegment,
  stripSampleCartItems,
} from './services/orderUtils'
import {
  buildGuestDemoPreviewOrder,
  createEmptyCustomerProfile,
  createEmptyFarmerDraftProfile,
  isDemoSampleModeEnabled,
} from './services/sampleModeUtils'
import {
  canNavigateToView,
  getActiveTabForAppView,
  getPathForAppView,
  normalizePathname,
  parseAppViewFromPathname,
} from './services/routingUtils'
import type {
  AccountRole,
  ActiveTab,
  AdminBusinessApplication,
  AdminFarmerApplication,
  AppView,
  AuthenticatedAccountInfo,
  AuthModalMode,
  BulkInquiryStatus,
  BusinessVerificationStatus,
  BuyerSegment,
  CartItem,
  CategoryFilter,
  ContactInquiryRecord,
  ContactInquiryStatus,
  CustomerProfile,
  DeliveryLocation,
  FarmerProfile,
  LanguageCode,
  NotificationRecord,
  OrderRecord,
  OrderStatus,
  Product,
  UserRole,
} from './types/marketplace'
import {
  normalizeSegmentForAccountRole,
  resolveAccountRoleFromSessionAndProfile,
} from './services/authSignupUtils'
import './App.css'

function buildAccountFromSessionUser(user: User): AuthenticatedAccountInfo {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>
  const metaName = typeof meta.full_name === 'string' ? meta.full_name.trim() : ''
  const metaBusiness =
    typeof meta.business_name === 'string' ? meta.business_name.trim() : ''
  const metaPhone = typeof meta.phone === 'string' ? meta.phone.trim() : ''
  const email = user.email ?? ''
  const fallbackName = metaName || (email ? email.split('@')[0] : 'FASALYA User')
  const role = resolveAccountRoleFromSessionAndProfile(meta)
  const initialBizStatus: BusinessVerificationStatus =
    role === 'restaurant' || role === 'retailer' ? 'pending' : 'none'
  const defaultSegment = normalizeSegmentForAccountRole(meta.default_segment, role, false)

  return {
    userId: user.id,
    email,
    fullName: fallbackName,
    phone: user.phone ?? metaPhone,
    role,
    businessName: metaBusiness,
    city: '',
    defaultSegment,
    hasProfileRow: false,
    hasFarmerProfile: false,
    isAdmin: isAuthorizedAdminUser(user),
    farmerRejectionReason: null,
    businessVerificationStatus: initialBizStatus,
    isBusinessVerified: false,
    businessRejectionReason: null,
    emailNotificationsEnabled: false,
    emailConsentUpdatedAt: null,
    lastSignInAt: user.last_sign_in_at ?? null,
    createdAt: user.created_at ?? null,
  }
}

function normalizeSegment(
  value: unknown,
  role: AccountRole,
  isBusinessVerified = false,
): BuyerSegment {
  return normalizeSegmentForAccountRole(value, role, isBusinessVerified)
}

function createEmptyFarmerDraft(fullName: string, phone: string): FarmerProfile {
  return {
    farmerName: fullName,
    farmName: '',
    phone,
    village: '',
    district: '',
    state: '',
    primaryCrops: '',
    fpoMemberId: '',
  }
}

function mapBuyerOrderToOrderRecord(
  order: BuyerOrderRecord,
  catalogProducts: Product[],
): OrderRecord {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    buyerName: order.buyerName,
    buyerPhone: order.buyerPhone,
    buyerSegment: order.buyerSegment,
    deliveryAddress: order.deliveryAddressSnapshot,
    deliveryAddressId: order.deliveryAddressId,
    etaLabel: order.etaLabel || 'ETA 20 mins',
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    paidAt: order.paidAt,
    totalAmount: order.totalAmount,
    notes: order.notes || undefined,
    isSamplePreview: false,
    items: order.items.map((item) => {
      const matchedCatalog = item.productId
        ? catalogProducts.find((p) => p.id === item.productId)
        : undefined
      return {
        id: item.id,
        productId: item.productId ?? item.id,
        name: item.productName,
        quantityKg: item.quantityKg,
        unitPrice: item.unitPricePerKg,
        pricingTier: item.pricingTier,
        itemStatus: item.itemStatus,
        farmerName: item.farmerName,
        image: item.imageUrl || matchedCatalog?.image || '',
      }
    }),
  }
}

export function App() {
  const [language, setLanguage] = useState<LanguageCode>(() => getInitialLanguage())
  const [activeView, setActiveView] = useState<AppView>(() =>
    typeof window !== 'undefined'
      ? parseAppViewFromPathname(window.location.pathname)
      : 'storefront',
  )
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    typeof window !== 'undefined'
      ? getActiveTabForAppView(parseAppViewFromPathname(window.location.pathname))
      : 'home',
  )

  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [authAccount, setAuthAccount] = useState<AuthenticatedAccountInfo | null>(null)
  const [lastAuthEvent, setLastAuthEvent] = useState<AuthChangeEvent | null>(null)
  const [farmerSubmitting, setFarmerSubmitting] = useState(false)
  const [farmerError, setFarmerError] = useState<string | null>(null)
  const [farmerSuccess, setFarmerSuccess] = useState<string | null>(null)
  const [farmerProducts, setFarmerProducts] = useState<Product[]>([])
  const [farmerProductsLoading, setFarmerProductsLoading] = useState(false)
  const [productSubmitting, setProductSubmitting] = useState(false)
  const [productError, setProductError] = useState<string | null>(null)
  const [adminApplications, setAdminApplications] = useState<AdminFarmerApplication[]>([])
  const [adminLoading, setAdminLoading] = useState(false)
  const [adminSubmitting, setAdminSubmitting] = useState(false)
  const [adminError, setAdminError] = useState<string | null>(null)
  const [adminRejectionNotes, setAdminRejectionNotes] = useState<Record<string, string>>({})
  const [adminBusinesses, setAdminBusinesses] = useState<AdminBusinessApplication[]>([])
  const [adminBusinessLoading, setAdminBusinessLoading] = useState(false)
  const [adminBusinessSubmitting, setAdminBusinessSubmitting] = useState(false)
  const [adminBusinessError, setAdminBusinessError] = useState<string | null>(null)
  const [customerProfileSubmitting, setCustomerProfileSubmitting] = useState(false)
  const [customerProfileError, setCustomerProfileError] = useState<string | null>(null)
  const [customerProfileSuccess, setCustomerProfileSuccess] = useState<string | null>(null)
  const [adminBulkInquiries, setAdminBulkInquiries] = useState<BulkInquiryRecord[]>([])
  const [adminContactInquiries, setAdminContactInquiries] = useState<
    ContactInquiryRecord[]
  >([])
  const [adminInquiriesLoading, setAdminInquiriesLoading] = useState(false)
  const [adminInquiriesSubmittingId, setAdminInquiriesSubmittingId] = useState<
    string | null
  >(null)
  const [adminInquiriesError, setAdminInquiriesError] = useState<string | null>(null)
  const [savedAddresses, setSavedAddresses] = useState<DeliveryAddressRecord[]>([])
  const [addressesLoading, setAddressesLoading] = useState(false)
  const [addressSubmitting, setAddressSubmitting] = useState(false)
  const [addressError, setAddressError] = useState<string | null>(null)
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null)
  const [orderActionError, setOrderActionError] = useState<string | null>(null)
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [farmerIncomingOrders, setFarmerIncomingOrders] = useState<FarmerIncomingOrderGroup[]>([])
  const [farmerIncomingLoading, setFarmerIncomingLoading] = useState(false)
  const [updatingOrderItemId, setUpdatingOrderItemId] = useState<string | null>(null)
  const [farmerIncomingError, setFarmerIncomingError] = useState<string | null>(null)
  const [bulkInquiries, setBulkInquiries] = useState<BulkInquiryRecord[]>([])
  const [bulkInquiriesLoading, setBulkInquiriesLoading] = useState(false)
  const [bulkInquiriesError, setBulkInquiriesError] = useState<string | null>(null)
  const loadedBulkUserIdRef = useRef<string | null>(null)
  const [notifications, setNotifications] = useState<NotificationRecord[]>([])
  const [notificationsPage, setNotificationsPage] = useState(1)
  const [notificationsHasMore, setNotificationsHasMore] = useState(false)
  const [notificationsUnreadCount, setNotificationsUnreadCount] = useState(0)
  const [notificationsLoading, setNotificationsLoading] = useState(false)
  const [notificationsLoadingMore, setNotificationsLoadingMore] = useState(false)
  const [notificationsError, setNotificationsError] = useState<string | null>(null)
  const [notificationsSessionExpired, setNotificationsSessionExpired] = useState(false)
  const [markingNotificationId, setMarkingNotificationId] = useState<string | null>(null)
  const [markingAllNotifications, setMarkingAllNotifications] = useState(false)
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)
  const activeNotificationUserRef = useRef<string | null>(null)
  const notificationsPageRef = useRef(1)
  const notificationRefreshTimerRef = useRef<number | null>(null)
  const [emailConsentUpdating, setEmailConsentUpdating] = useState(false)
  const [emailConsentError, setEmailConsentError] = useState<string | null>(null)
  const [emailConsentSuccess, setEmailConsentSuccess] = useState<string | null>(null)

  const demoSampleMode = isDemoSampleModeEnabled(import.meta.env)
  const [products, setProducts] = useState<Product[]>([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const hasLiveMarketplaceRef = useRef(false)
  const [orders, setOrders] = useState<OrderRecord[]>(() =>
    demoSampleMode ? marketplaceSampleService.getInitialOrders() : [],
  )
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile>(() =>
    demoSampleMode
      ? marketplaceSampleService.getDefaultCustomerProfile()
      : createEmptyCustomerProfile(),
  )
  const [farmerProfile, setFarmerProfile] = useState<FarmerProfile>(() =>
    demoSampleMode
      ? marketplaceSampleService.getDefaultFarmerProfile()
      : createEmptyFarmerDraftProfile(),
  )

  const [selectedLocation, setSelectedLocation] = useState<DeliveryLocation>(
    DELIVERY_LOCATIONS[0],
  )
  const [isLocationOpen, setIsLocationOpen] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [detailProduct, setDetailProduct] = useState<Product | null>(null)
  const [cartItems, setCartItems] = useState<CartItem[]>([])
  const cartItemsRef = useRef<CartItem[]>(cartItems)
  const [isCartOpen, setIsCartOpen] = useState(false)
  const [authModal, setAuthModal] = useState<{
    isOpen: boolean
    mode: AuthModalMode
    role: UserRole
  }>({
    isOpen: false,
    mode: 'login',
    role: 'buyer',
  })
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const languageRef = useRef<LanguageCode>(language)
  const authModalOpenRef = useRef(authModal.isOpen)
  const previousUserIdRef = useRef<string | null>(null)

  const t = TRANSLATIONS[language]

  useEffect(() => {
    languageRef.current = language
  }, [language])

  useEffect(() => {
    cartItemsRef.current = cartItems
  }, [cartItems])

  useEffect(() => {
    authModalOpenRef.current = authModal.isOpen
  }, [authModal.isOpen])

  useEffect(() => {
    document.documentElement.lang = language
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
    } catch {
      // Ignore storage write errors in restricted contexts
    }
  }, [language])

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToastMessage(message)
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null)
    }, 3400)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [])

  const loadPublicVerifiedProducts = useCallback(async () => {
    setCatalogError(null)
    try {
      const verifiedProducts = await farmerProductService.fetchPublicVerifiedProducts()
      hasLiveMarketplaceRef.current = true
      if (verifiedProducts.length > 0) {
        setProducts(verifiedProducts)
      } else if (demoSampleMode) {
        setProducts(marketplaceSampleService.getInitialProducts())
      } else {
        setProducts([])
      }
    } catch {
      if (demoSampleMode && !hasLiveMarketplaceRef.current) {
        setProducts(marketplaceSampleService.getInitialProducts())
      } else {
        setCatalogError(TRANSLATIONS[languageRef.current].catalogLoadErrorDesc)
        setProducts([])
      }
    }
  }, [demoSampleMode])

  useEffect(() => {
    let active = true

    const loadInitialMarketplace = async () => {
      setCatalogLoading(true)
      setCatalogError(null)
      try {
        const verifiedProducts = await farmerProductService.fetchPublicVerifiedProducts()
        if (!active) return
        hasLiveMarketplaceRef.current = true
        if (verifiedProducts.length > 0) {
          setProducts(verifiedProducts)
        } else if (demoSampleMode) {
          setProducts(marketplaceSampleService.getInitialProducts())
        } else {
          setProducts([])
        }
      } catch {
        if (!active) return
        if (demoSampleMode) {
          setProducts(marketplaceSampleService.getInitialProducts())
        } else {
          setCatalogError(TRANSLATIONS[languageRef.current].catalogLoadErrorDesc)
          setProducts([])
        }
      } finally {
        if (active) {
          setCatalogLoading(false)
        }
      }
    }

    void loadInitialMarketplace()

    return () => {
      active = false
    }
  }, [demoSampleMode])

  const loadMyBulkInquiries = useCallback(
    async (userId: string, force = false) => {
      if (!force && loadedBulkUserIdRef.current === userId) {
        return
      }

      setBulkInquiriesLoading(true)
      setBulkInquiriesError(null)
      try {
        const loaded = await inquiryService.fetchMyBulkInquiries()
        loadedBulkUserIdRef.current = userId
        setBulkInquiries(loaded)
      } catch (error) {
        setBulkInquiriesError(
          error instanceof Error && error.message
            ? error.message
            : TRANSLATIONS[languageRef.current].submissionFailedLabel,
        )
      } finally {
        setBulkInquiriesLoading(false)
      }
    },
    [],
  )

  const loadNotificationsForUser = useCallback(
    async (
      userId: string,
      options?: { background?: boolean; preserveLoadedDepth?: boolean },
    ) => {
      if (activeNotificationUserRef.current !== userId) {
        return
      }

      if (!options?.background) {
        setNotificationsLoading(true)
      }
      setNotificationsError(null)
      setNotificationsSessionExpired(false)

      const loadedPages = options?.preserveLoadedDepth
        ? Math.max(1, notificationsPageRef.current)
        : 1
      const pageSize = Math.min(
        MAX_NOTIFICATION_PAGE_SIZE,
        loadedPages * DEFAULT_NOTIFICATION_PAGE_SIZE,
      )

      try {
        const [pageResult, unreadCount] = await Promise.all([
          notificationService.getNotifications({ page: 1, pageSize }),
          notificationService.getUnreadNotificationCount(),
        ])

        if (activeNotificationUserRef.current !== userId) {
          return
        }

        const resolvedPage = options?.preserveLoadedDepth
          ? Math.max(1, Math.ceil(pageSize / DEFAULT_NOTIFICATION_PAGE_SIZE))
          : 1
        notificationsPageRef.current = resolvedPage
        setNotifications(pageResult.items)
        setNotificationsPage(resolvedPage)
        setNotificationsHasMore(pageResult.hasMore)
        setNotificationsUnreadCount(unreadCount)
      } catch (error) {
        if (activeNotificationUserRef.current !== userId) {
          return
        }

        const isSessionErr =
          isNotificationServiceError(error) &&
          (error.code === 'SESSION_EXPIRED' || error.code === 'UNAUTHENTICATED')
        setNotificationsSessionExpired(isSessionErr)
        setNotificationsError(
          error instanceof Error && error.message
            ? error.message
            : TRANSLATIONS[languageRef.current].notifications.errorTitle,
        )
      } finally {
        if (activeNotificationUserRef.current === userId && !options?.background) {
          setNotificationsLoading(false)
        }
      }
    },
    [],
  )

  const applySignedOutState = useCallback(() => {
    setAuthAccount(null)
    setFarmerError(null)
    setFarmerSuccess(null)
    setFarmerProducts([])
    setFarmerProductsLoading(false)
    setProductError(null)
    setAdminApplications([])
    setAdminLoading(false)
    setAdminError(null)
    setAdminRejectionNotes({})
    setAdminBusinesses([])
    setAdminBusinessLoading(false)
    setAdminBusinessSubmitting(false)
    setAdminBusinessError(null)
    setCustomerProfileSubmitting(false)
    setCustomerProfileError(null)
    setCustomerProfileSuccess(null)
    setAdminBulkInquiries([])
    setAdminContactInquiries([])
    setAdminInquiriesLoading(false)
    setAdminInquiriesSubmittingId(null)
    setAdminInquiriesError(null)
    setSavedAddresses([])
    setAddressesLoading(false)
    setAddressError(null)
    setOrdersLoading(false)
    setCancellingOrderId(null)
    setOrderActionError(null)
    setCheckoutSubmitting(false)
    setCheckoutError(null)
    setFarmerIncomingOrders([])
    setFarmerIncomingLoading(false)
    setUpdatingOrderItemId(null)
    setFarmerIncomingError(null)
    loadedBulkUserIdRef.current = null
    setBulkInquiries([])
    setBulkInquiriesLoading(false)
    setBulkInquiriesError(null)
    activeNotificationUserRef.current = null
    notificationsPageRef.current = 1
    if (notificationRefreshTimerRef.current !== null) {
      window.clearTimeout(notificationRefreshTimerRef.current)
      notificationRefreshTimerRef.current = null
    }
    setNotifications([])
    setNotificationsPage(1)
    setNotificationsHasMore(false)
    setNotificationsUnreadCount(0)
    setNotificationsLoading(false)
    setNotificationsLoadingMore(false)
    setNotificationsError(null)
    setNotificationsSessionExpired(false)
    setMarkingNotificationId(null)
    setMarkingAllNotifications(false)
    setIsNotificationsOpen(false)
    setEmailConsentUpdating(false)
    setEmailConsentError(null)
    setEmailConsentSuccess(null)
    setActiveView((prev) => {
      if (prev === 'admin') {
        if (typeof window !== 'undefined' && normalizePathname(window.location.pathname) === '/admin') {
          window.history.replaceState({ view: 'storefront' }, '', '/')
        }
        setActiveTab('home')
        return 'storefront'
      }
      return prev
    })
    setCustomerProfile(
      demoSampleMode
        ? marketplaceSampleService.getDefaultCustomerProfile()
        : createEmptyCustomerProfile(),
    )
    setFarmerProfile(
      demoSampleMode
        ? marketplaceSampleService.getDefaultFarmerProfile()
        : createEmptyFarmerDraftProfile(),
    )
    setOrders(demoSampleMode ? marketplaceSampleService.getInitialOrders() : [])
    setCartItems([])
    setIsCartOpen(false)
    void loadPublicVerifiedProducts()
  }, [demoSampleMode, loadPublicVerifiedProducts])

  // Restore persisted Supabase session on load & track login/logout events.
  useEffect(() => {
    let isMounted = true

    const isRecoveryUrl =
      typeof window !== 'undefined' &&
      (window.location.hash.includes('type=recovery') ||
        new URLSearchParams(window.location.search).get('type') === 'recovery')

    const clearRecoveryParamsFromUrl = () => {
      if (typeof window === 'undefined') return
      if (
        window.location.hash.includes('type=recovery') ||
        window.location.hash.includes('access_token=')
      ) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname + window.location.search,
        )
      }
    }

    const restoreSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (!isMounted) return
        if (error) {
          previousUserIdRef.current = null
          setSession(null)
          return
        }
        const restoredSession = data.session ?? null
        previousUserIdRef.current = restoredSession?.user.id ?? null
        setSession(restoredSession)
        if (restoredSession && isRecoveryUrl) {
          setAuthModal({ isOpen: true, mode: 'recovery', role: 'buyer' })
          clearRecoveryParamsFromUrl()
        }
      } catch {
        if (!isMounted) return
        previousUserIdRef.current = null
        setSession(null)
      } finally {
        if (isMounted) {
          setAuthLoading(false)
        }
      }
    }

    void restoreSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return

      setLastAuthEvent(event)
      setSession(nextSession ?? null)
      setAuthLoading(false)

      const nextUserId = nextSession?.user.id ?? null
      const prevUserId = previousUserIdRef.current

      if (event === 'PASSWORD_RECOVERY') {
        previousUserIdRef.current = nextUserId
        setAuthModal({ isOpen: true, mode: 'recovery', role: 'buyer' })
        clearRecoveryParamsFromUrl()
        return
      }

      if (event === 'INITIAL_SESSION') {
        previousUserIdRef.current = nextUserId
        return
      }

      if (event === 'SIGNED_IN') {
        previousUserIdRef.current = nextUserId
        if (!authModalOpenRef.current && nextUserId && prevUserId !== nextUserId) {
          const fallback = buildAccountFromSessionUser(nextSession!.user)
          showToast(
            TRANSLATIONS[languageRef.current].toasts.authSessionSignedIn(
              fallback.fullName || fallback.email,
            ),
          )
        }
        return
      }

      if (event === 'SIGNED_OUT') {
        previousUserIdRef.current = null
        applySignedOutState()
        if (prevUserId !== null) {
          showToast(TRANSLATIONS[languageRef.current].toasts.authSignedOut)
        }
      }
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [applySignedOutState, showToast])

  // Load actual authenticated user profile & farmer registration state from Supabase
  useEffect(() => {
    const activeUser = session?.user
    if (!activeUser) return

    let cancelled = false

    const hydrateAuthenticatedProfile = async () => {
      const { remaining, removedCount } = stripSampleCartItems(cartItemsRef.current)
      if (removedCount > 0) {
        setCartItems(remaining)
        showToast(TRANSLATIONS[languageRef.current].toasts.sampleCartClearedOnSignIn(removedCount))
      }

      const baseAccount = buildAccountFromSessionUser(activeUser)

      // Seed immediate state from Supabase Auth user so sample data never displays for signed-in users
      setAuthAccount(baseAccount)
      setCustomerProfile({
        fullName: baseAccount.fullName,
        phone: baseAccount.phone,
        email: baseAccount.email,
        defaultSegment: baseAccount.defaultSegment,
        businessName: baseAccount.businessName,
        savedAddress: '',
        city: baseAccount.city,
      })
      setFarmerProfile(createEmptyFarmerDraft(baseAccount.fullName, baseAccount.phone))

      try {
        const [profileRes, farmerRes, loadedAddresses, loadedBuyerOrders] = await Promise.all([
          supabase
            .from('profiles')
            .select(
              'id, role, full_name, phone, email, business_name, default_segment, preferred_language, city, business_verification_status, is_business_verified, business_rejection_reason, email_notifications_enabled, email_consent_updated_at',
            )
            .eq('id', activeUser.id)
            .maybeSingle(),
          supabase
            .from('farmer_profiles')
            .select(
              'id, farmer_name, farm_name, phone, district, state, primary_crops, fpo_member_id, verification_status, is_verified, rejection_reason',
            )
            .eq('user_id', activeUser.id)
            .maybeSingle(),
          deliveryAddressService.listDeliveryAddresses(activeUser.id).catch(() => []),
          orderService.fetchBuyerOrders(activeUser.id).catch(() => []),
        ])

        if (cancelled) return

        const profileRow = profileRes.error ? null : profileRes.data
        const farmerRow = farmerRes.error ? null : farmerRes.data
        const defaultAddressRow =
          loadedAddresses.find((a) => a.isDefault) ?? loadedAddresses[0] ?? null

        setSavedAddresses(loadedAddresses)
        setOrders(
          loadedBuyerOrders.map((order) => mapBuyerOrderToOrderRecord(order, products)),
        )

        const userMeta = (activeUser.user_metadata ?? {}) as Record<string, unknown>
        const resolvedRole = resolveAccountRoleFromSessionAndProfile(
          userMeta,
          profileRow?.role,
        )
        const resolvedFullName =
          (typeof profileRow?.full_name === 'string' && profileRow.full_name.trim()) ||
          baseAccount.fullName
        const resolvedPhone =
          (typeof profileRow?.phone === 'string' && profileRow.phone.trim()) ||
          baseAccount.phone
        const resolvedEmail =
          (typeof profileRow?.email === 'string' && profileRow.email.trim()) ||
          baseAccount.email
        const resolvedBusiness =
          (typeof profileRow?.business_name === 'string' && profileRow.business_name) ||
          baseAccount.businessName
        const resolvedCity =
          (typeof profileRow?.city === 'string' && profileRow.city) ||
          defaultAddressRow?.city ||
          ''
        const rawBizStatus = profileRow?.business_verification_status
        const resolvedBusinessStatus: BusinessVerificationStatus =
          rawBizStatus === 'approved' ||
          rawBizStatus === 'rejected' ||
          rawBizStatus === 'pending'
            ? rawBizStatus
            : resolvedRole === 'restaurant' || resolvedRole === 'retailer'
              ? 'pending'
              : 'none'
        const resolvedBusinessVerified =
          profileRow?.is_business_verified === true &&
          resolvedBusinessStatus === 'approved'
        const resolvedBusinessRejection =
          typeof profileRow?.business_rejection_reason === 'string' &&
          profileRow.business_rejection_reason.trim()
            ? profileRow.business_rejection_reason.trim()
            : null
        const resolvedFarmerRejection =
          typeof farmerRow?.rejection_reason === 'string' &&
          farmerRow.rejection_reason.trim()
            ? farmerRow.rejection_reason.trim()
            : null
        const resolvedSegment = normalizeSegment(
          profileRow?.default_segment,
          resolvedRole,
          resolvedBusinessVerified,
        )

        const formattedSavedAddress = defaultAddressRow
          ? formatDeliveryAddressSnapshot(defaultAddressRow)
          : ''

        const nextAccount: AuthenticatedAccountInfo = {
          userId: activeUser.id,
          email: resolvedEmail,
          fullName: resolvedFullName,
          phone: resolvedPhone,
          role: resolvedRole,
          businessName: resolvedBusiness,
          city: resolvedCity,
          defaultSegment: resolvedSegment,
          hasProfileRow: Boolean(profileRow),
          hasFarmerProfile: Boolean(farmerRow),
          isAdmin: isAuthorizedAdminUser(activeUser),
          farmerProfileId: typeof farmerRow?.id === 'string' ? farmerRow.id : undefined,
          farmerVerificationStatus: farmerRow
            ? normalizeVerificationStatus(farmerRow.verification_status)
            : undefined,
          isFarmerVerified:
            typeof farmerRow?.is_verified === 'boolean' ? farmerRow.is_verified : undefined,
          farmerRejectionReason: resolvedFarmerRejection,
          businessVerificationStatus: resolvedBusinessStatus,
          isBusinessVerified: resolvedBusinessVerified,
          businessRejectionReason: resolvedBusinessRejection,
          emailNotificationsEnabled: profileRow?.email_notifications_enabled === true,
          emailConsentUpdatedAt:
            typeof profileRow?.email_consent_updated_at === 'string' &&
            profileRow.email_consent_updated_at.trim()
              ? profileRow.email_consent_updated_at
              : null,
          lastSignInAt: activeUser.last_sign_in_at ?? null,
          createdAt: activeUser.created_at ?? null,
        }

        setAuthAccount(nextAccount)
        setCustomerProfile({
          fullName: resolvedFullName,
          phone: resolvedPhone,
          email: resolvedEmail,
          defaultSegment: resolvedSegment,
          businessName: resolvedBusiness,
          savedAddress: formattedSavedAddress,
          city: resolvedCity,
        })

        if (farmerRow) {
          const parsedLocation = splitVillageAndDistrict(farmerRow.district)
          setFarmerProfile({
            farmerName: farmerRow.farmer_name ?? resolvedFullName,
            farmName: farmerRow.farm_name ?? '',
            phone: farmerRow.phone ?? resolvedPhone,
            village: parsedLocation.village,
            district: parsedLocation.district,
            state: farmerRow.state ?? '',
            primaryCrops: farmerRow.primary_crops ?? '',
            fpoMemberId: farmerRow.fpo_member_id ?? '',
          })
          if (typeof farmerRow.id === 'string') {
            setFarmerProductsLoading(true)
            setFarmerIncomingLoading(true)
            try {
              const [ownProducts, incomingGroups] = await Promise.all([
                farmerProductService.fetchFarmerOwnProducts(farmerRow.id, {
                  farmerName: farmerRow.farmer_name ?? resolvedFullName,
                  farmName: farmerRow.farm_name ?? '',
                  isVerified:
                    farmerRow.verification_status === 'approved' &&
                    Boolean(farmerRow.is_verified),
                }),
                orderService.fetchFarmerIncomingOrders(farmerRow.id).catch(() => []),
              ])
              if (!cancelled) {
                setFarmerProducts(ownProducts)
                setFarmerIncomingOrders(incomingGroups)
              }
            } catch {
              if (!cancelled) {
                setFarmerProducts([])
                setFarmerIncomingOrders([])
              }
            } finally {
              if (!cancelled) {
                setFarmerProductsLoading(false)
                setFarmerIncomingLoading(false)
              }
            }
          }
        } else {
          setFarmerProfile(createEmptyFarmerDraft(resolvedFullName, resolvedPhone))
          setFarmerProducts([])
          setFarmerIncomingOrders([])
        }

        if (isAuthorizedAdminUser(activeUser)) {
          setAdminLoading(true)
          setAdminError(null)
          setAdminBusinessLoading(true)
          setAdminBusinessError(null)
          setAdminInquiriesLoading(true)
          setAdminInquiriesError(null)

          const [appsResult, businessesResult, inquiriesResult] = await Promise.allSettled([
            adminVerificationService.listFarmerApplications(activeUser),
            adminVerificationService.listBusinessApplications(activeUser),
            adminInquiryService.listAllInquiries(activeUser),
          ])

          if (!cancelled) {
            if (appsResult.status === 'fulfilled') {
              setAdminApplications(appsResult.value)
            } else {
              setAdminError(
                appsResult.reason instanceof Error && appsResult.reason.message
                  ? appsResult.reason.message
                  : TRANSLATIONS[languageRef.current].adminServerSetupNotice,
              )
            }
            setAdminLoading(false)

            if (businessesResult.status === 'fulfilled') {
              setAdminBusinesses(businessesResult.value)
            } else {
              setAdminBusinessError(
                businessesResult.reason instanceof Error && businessesResult.reason.message
                  ? businessesResult.reason.message
                  : TRANSLATIONS[languageRef.current].adminServerSetupNotice,
              )
            }
            setAdminBusinessLoading(false)

            if (inquiriesResult.status === 'fulfilled') {
              setAdminBulkInquiries(inquiriesResult.value.bulkInquiries)
              setAdminContactInquiries(inquiriesResult.value.contactInquiries)
            } else {
              setAdminInquiriesError(
                inquiriesResult.reason instanceof Error &&
                  inquiriesResult.reason.message
                  ? inquiriesResult.reason.message
                  : TRANSLATIONS[languageRef.current].adminInquiriesServerSetupNotice,
              )
            }
            setAdminInquiriesLoading(false)
          }
        } else {
          setAdminApplications([])
          setAdminError(null)
          setAdminBusinesses([])
          setAdminBusinessError(null)
          setAdminBulkInquiries([])
          setAdminContactInquiries([])
          setAdminInquiriesError(null)
        }

        if (loadedBulkUserIdRef.current !== activeUser.id) {
          setBulkInquiriesLoading(true)
          setBulkInquiriesError(null)
          try {
            const loadedInquiries = await inquiryService.fetchMyBulkInquiries()
            if (!cancelled) {
              loadedBulkUserIdRef.current = activeUser.id
              setBulkInquiries(loadedInquiries)
            }
          } catch (error) {
            if (!cancelled) {
              setBulkInquiriesError(
                error instanceof Error && error.message
                  ? error.message
                  : TRANSLATIONS[languageRef.current].submissionFailedLabel,
              )
            }
          } finally {
            if (!cancelled) {
              setBulkInquiriesLoading(false)
            }
          }
        }

        void loadPublicVerifiedProducts()
      } catch {
        // Keep session-derived account info if Supabase tables are unreachable or unmigrated
      }
    }

    void hydrateAuthenticatedProfile()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadPublicVerifiedProducts, session])

  const handleLanguageChange = (nextLang: LanguageCode) => {
    setLanguage(nextLang)
    const option = LANGUAGE_OPTIONS.find((item) => item.code === nextLang)
    const nextDict = TRANSLATIONS[nextLang]
    showToast(nextDict.toasts.languageSwitched(option?.nativeLabel ?? nextLang))
  }

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handlePopState = () => {
      const nextView = parseAppViewFromPathname(window.location.pathname)
      setActiveView(nextView)
      setActiveTab(getActiveTabForAppView(nextView))
      setIsCartOpen(false)
      setDetailProduct(null)
    }
    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  const handleNavigateView = (
    view: AppView,
    options?: { replace?: boolean; skipScroll?: boolean },
  ) => {
    if (
      !canNavigateToView(view, {
        authLoading,
        isAdmin: Boolean(authAccount?.isAdmin),
      })
    ) {
      showToast(t.adminAccessDeniedTitle)
      setActiveView('storefront')
      setActiveTab('home')
      if (typeof window !== 'undefined') {
        window.history.replaceState({ view: 'storefront' }, '', '/')
      }
      return
    }

    setActiveView(view)
    setActiveTab(getActiveTabForAppView(view))
    if (typeof window !== 'undefined') {
      const nextPath = getPathForAppView(view)
      const currentPath = normalizePathname(window.location.pathname)
      if (currentPath !== nextPath) {
        if (options?.replace) {
          window.history.replaceState({ view }, '', nextPath)
        } else {
          window.history.pushState({ view }, '', nextPath)
        }
      }
    }
    if (!options?.skipScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleBottomTabSelect = (tab: ActiveTab) => {
    if (tab === 'home') {
      handleNavigateView('storefront')
    } else if (tab === 'categories') {
      handleNavigateView('storefront', { skipScroll: true })
      setActiveTab('categories')
      window.setTimeout(() => {
        document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth' })
      }, 60)
    } else if (tab === 'bulk') {
      handleNavigateView('bulk')
    } else if (tab === 'orders') {
      handleNavigateView('orders')
    } else if (tab === 'farmer') {
      handleNavigateView('farmer')
    }
  }

  const handleSelectCategory = (categoryId: CategoryFilter) => {
    setSelectedCategory(categoryId)
    handleNavigateView('storefront', { skipScroll: true })
    window.setTimeout(() => {
      document.getElementById('marketplace')?.scrollIntoView({ behavior: 'smooth' })
    }, 60)
  }

  const handleAddQuantityToCart = (product: Product, addKg: number) => {
    if (session?.user && isSamplePreviewProduct(product)) {
      showToast(t.samplePreviewAddBlocked)
      return
    }

    setCartItems((prev) => {
      const existing = prev.find((item) => item.product.id === product.id)
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? {
                ...item,
                quantityKg: Math.min(item.quantityKg + addKg, product.stockKg),
              }
            : item,
        )
      }
      return [...prev, { product, quantityKg: Math.min(addKg, product.stockKg) }]
    })
    const displayName = product.id.startsWith('prod-custom-')
      ? product.name
      : getLocalizedProduct(product, language).name
    showToast(t.toasts.addedToCart(addKg, displayName))
  }

  const handleRemoveSampleCartItems = () => {
    setCartItems((prev) => stripSampleCartItems(prev).remaining)
    setCheckoutError(null)
  }

  const handleAddBulkToCart = (
    product: Product,
    quantityKg: number,
    segment: BuyerSegment,
  ) => {
    const procurementCheck = evaluateBulkProcurementEligibility({
      isAuthenticated: Boolean(authAccount),
      accountRole: authAccount?.role,
      isBusinessVerified: authAccount?.isBusinessVerified,
      businessVerificationStatus: authAccount?.businessVerificationStatus,
      requestedSegment: segment,
    })

    if (!procurementCheck.eligibleForWholesalePricing) {
      showToast(
        procurementCheck.reason === 'unverified_business'
          ? t.businessWholesalePendingNotice
          : t.businessAccountRequired,
      )
      return
    }

    const lotCheck = evaluateWholesaleLotEligibility(product, quantityKg)
    if (!lotCheck.eligible) {
      showToast(t.insufficientStockLabel)
      return
    }

    setCustomerProfile((prev) => ({
      ...prev,
      defaultSegment: procurementCheck.effectiveSegment,
    }))
    handleAddQuantityToCart(product, quantityKg)
  }

  const handleUpdateQuantity = (productId: string, nextQty: number) => {
    setCartItems((prev) => {
      if (nextQty <= 0) {
        return prev.filter((item) => item.product.id !== productId)
      }
      return prev.map((item) =>
        item.product.id === productId
          ? { ...item, quantityKg: Math.min(nextQty, item.product.stockKg) }
          : item,
      )
    })
  }

  const handleRemoveItem = (productId: string) => {
    setCartItems((prev) => prev.filter((item) => item.product.id !== productId))
  }

  const handleClearCart = () => {
    setCartItems([])
  }

  const refreshSavedAddresses = useCallback(async (userId: string) => {
    setAddressesLoading(true)
    try {
      const addresses = await deliveryAddressService.listDeliveryAddresses(userId)
      setSavedAddresses(addresses)
      const defaultRow = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null
      setCustomerProfile((prev) => ({
        ...prev,
        savedAddress: defaultRow ? formatDeliveryAddressSnapshot(defaultRow) : '',
      }))
    } catch {
      // Preserve existing address state on transient read failure
    } finally {
      setAddressesLoading(false)
    }
  }, [])

  const refreshBuyerOrders = useCallback(
    async (userId: string): Promise<BuyerOrderRecord[]> => {
      setOrdersLoading(true)
      try {
        const buyerOrders = await orderService.fetchBuyerOrders(userId)
        setOrders(
          buyerOrders.map((order) => mapBuyerOrderToOrderRecord(order, products)),
        )
        return buyerOrders
      } catch (error) {
        setOrderActionError(
          error instanceof Error ? error.message : t.validation.authGenericError,
        )
        return []
      } finally {
        setOrdersLoading(false)
      }
    },
    [products, t.validation.authGenericError],
  )

  const refreshFarmerIncomingOrders = useCallback(async (farmerProfileId: string) => {
    setFarmerIncomingLoading(true)
    try {
      const groups = await orderService.fetchFarmerIncomingOrders(farmerProfileId)
      setFarmerIncomingOrders(groups)
    } catch (error) {
      setFarmerIncomingError(
        error instanceof Error ? error.message : 'Unable to load incoming orders.',
      )
    } finally {
      setFarmerIncomingLoading(false)
    }
  }, [])

  const refreshSignedInFarmerProducts = useCallback(async () => {
    if (!authAccount?.farmerProfileId) return
    try {
      const ownProducts = await farmerProductService.fetchFarmerOwnProducts(
        authAccount.farmerProfileId,
        {
          farmerName: farmerProfile.farmerName || authAccount.fullName,
          farmName: farmerProfile.farmName,
          isVerified:
            authAccount.farmerVerificationStatus === 'approved' &&
            Boolean(authAccount.isFarmerVerified),
        },
      )
      setFarmerProducts(ownProducts)
    } catch {
      // Ignore transient refresh errors
    }
  }, [authAccount, farmerProfile.farmName, farmerProfile.farmerName])

  const clearAddressFeedback = useCallback(() => {
    setAddressError(null)
  }, [])

  const clearCheckoutError = useCallback(() => {
    setCheckoutError(null)
  }, [])

  const handleSaveNewAddressFromCart = async (
    input: DeliveryAddressInput,
  ): Promise<DeliveryAddressRecord | null> => {
    if (!session?.user) return null
    setAddressSubmitting(true)
    setAddressError(null)
    try {
      const created = await deliveryAddressService.createDeliveryAddress(
        session.user.id,
        input,
      )
      await refreshSavedAddresses(session.user.id)
      showToast(t.toasts.addressSaved)
      return created
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : t.validation.authGenericError
      setAddressError(msg)
      setCheckoutError(msg)
      return null
    } finally {
      setAddressSubmitting(false)
    }
  }

  const handleCreateAddress = async (input: DeliveryAddressInput): Promise<boolean> => {
    if (!session?.user) return false
    setAddressSubmitting(true)
    setAddressError(null)
    try {
      await deliveryAddressService.createDeliveryAddress(session.user.id, input)
      await refreshSavedAddresses(session.user.id)
      showToast(t.toasts.addressSaved)
      return true
    } catch (error) {
      setAddressError(
        error instanceof Error ? error.message : t.validation.authGenericError,
      )
      return false
    } finally {
      setAddressSubmitting(false)
    }
  }

  const handleUpdateAddress = async (
    addressId: string,
    input: DeliveryAddressInput,
  ): Promise<boolean> => {
    if (!session?.user) return false
    setAddressSubmitting(true)
    setAddressError(null)
    try {
      await deliveryAddressService.updateDeliveryAddress(
        addressId,
        session.user.id,
        input,
      )
      await refreshSavedAddresses(session.user.id)
      showToast(t.toasts.addressSaved)
      return true
    } catch (error) {
      setAddressError(
        error instanceof Error ? error.message : t.validation.authGenericError,
      )
      return false
    } finally {
      setAddressSubmitting(false)
    }
  }

  const handleSetDefaultAddress = async (addressId: string) => {
    if (!session?.user) return
    setAddressSubmitting(true)
    setAddressError(null)
    try {
      await deliveryAddressService.setDefaultDeliveryAddress(
        addressId,
        session.user.id,
      )
      await refreshSavedAddresses(session.user.id)
      showToast(t.toasts.defaultAddressUpdated)
    } catch (error) {
      setAddressError(
        error instanceof Error ? error.message : t.validation.authGenericError,
      )
    } finally {
      setAddressSubmitting(false)
    }
  }

  const handleDeleteAddress = async (addressId: string) => {
    if (!session?.user) return
    setAddressSubmitting(true)
    setAddressError(null)
    try {
      await deliveryAddressService.deleteDeliveryAddress(addressId, session.user.id)
      await refreshSavedAddresses(session.user.id)
      showToast(t.toasts.addressDeleted)
    } catch (error) {
      setAddressError(
        error instanceof Error ? error.message : t.validation.authGenericError,
      )
    } finally {
      setAddressSubmitting(false)
    }
  }

  const handlePlaceOrder = async (
    details: CheckoutConfirmDetails,
  ): Promise<boolean> => {
    if (cartItems.length === 0) return false
    setCheckoutError(null)

    // Guest showcase preview path — strictly opt-in for demo mode only (never persisted or live)
    if (!session?.user) {
      if (!demoSampleMode) {
        setCheckoutError(t.checkoutAuthRequiredDesc)
        handleOpenAuth('login', 'buyer')
        return false
      }
      const effectiveSeg: BuyerSegment = 'household'
      const totalAmount = marketplaceSampleService.calculateCartTotal(
        cartItems,
        effectiveSeg,
      )
      const newOrder = buildGuestDemoPreviewOrder({
        buyerName: details.buyerName,
        deliveryAddressSnapshot: details.deliveryAddressSnapshot,
        etaMinutes: selectedLocation.etaMinutes,
        cartItems,
        totalAmount,
        notes: details.notes,
      })

      setOrders((prev) => [newOrder, ...prev])
      setCartItems([])
      setIsCartOpen(false)
      handleNavigateView('orders')
      showToast(t.toasts.orderPlaced(newOrder.id))
      return true
    }

    const { sampleItems } = partitionCartItemsForLiveCheckout(cartItems)
    if (sampleItems.length > 0) {
      setCheckoutError(t.sampleCheckoutBlockedDesc)
      return false
    }

    // Authenticated transactional Supabase checkout via `create_checkout_order` RPC
    setCheckoutSubmitting(true)
    try {
      const accountRole = authAccount?.role ?? 'customer'
      const orderId = await orderService.createCheckoutOrder({
        items: cartItems,
        accountRole,
        isBusinessVerified: Boolean(
          authAccount?.isBusinessVerified &&
            authAccount.businessVerificationStatus === 'approved',
        ),
        requestedSegment: details.buyerSegment,
        buyerName: details.buyerName,
        buyerPhone: details.buyerPhone || customerProfile.phone || authAccount?.phone,
        deliveryAddressId: details.deliveryAddressId ?? null,
        deliveryAddressSnapshot: details.deliveryAddressId
          ? null
          : details.deliveryAddressSnapshot,
        etaLabel: `ETA ${selectedLocation.etaMinutes} mins`,
        notes: details.notes,
      })

      const [, updatedOrders] = await Promise.all([
        loadPublicVerifiedProducts(),
        refreshBuyerOrders(session.user.id),
        refreshSignedInFarmerProducts(),
        authAccount?.farmerProfileId
          ? refreshFarmerIncomingOrders(authAccount.farmerProfileId)
          : Promise.resolve(),
      ])

      const placed = updatedOrders.find((o) => o.id === orderId)

      setCartItems([])
      setIsCartOpen(false)
      handleNavigateView('orders')
      showToast(t.toasts.liveOrderPlaced(placed?.orderNumber ?? orderId))
      return true
    } catch (error) {
      setCheckoutError(
        error instanceof Error && error.message
          ? error.message
          : t.validation.authGenericError,
      )
      return false
    } finally {
      setCheckoutSubmitting(false)
    }
  }

  const handleCancelBuyerOrder = async (orderId: string): Promise<boolean> => {
    if (!session?.user) return false
    setCancellingOrderId(orderId)
    setOrderActionError(null)
    try {
      const cancelledRow = await orderService.cancelBuyerOrder(orderId)
      await Promise.all([
        loadPublicVerifiedProducts(),
        refreshBuyerOrders(session.user.id),
        refreshSignedInFarmerProducts(),
        authAccount?.farmerProfileId
          ? refreshFarmerIncomingOrders(authAccount.farmerProfileId)
          : Promise.resolve(),
      ])
      showToast(t.toasts.orderCancelled(cancelledRow.order_number))
      return true
    } catch (error) {
      setOrderActionError(
        error instanceof Error && error.message
          ? error.message
          : t.validation.authGenericError,
      )
      return false
    } finally {
      setCancellingOrderId(null)
    }
  }

  const handleUpdateFarmerOrderItemStatus = async (
    orderItemId: string,
    nextStatus: FarmerNextFulfillmentStatus,
  ) => {
    if (!authAccount?.farmerProfileId) return
    setUpdatingOrderItemId(orderItemId)
    setFarmerIncomingError(null)
    try {
      const updated = await orderService.updateFarmerOrderItemStatus(
        orderItemId,
        nextStatus,
      )
      await Promise.all([
        refreshFarmerIncomingOrders(authAccount.farmerProfileId),
        session?.user ? refreshBuyerOrders(session.user.id) : Promise.resolve(),
      ])
      showToast(
        t.toasts.orderStatusUpdated(
          updated.product_name_snapshot,
          t.orderStatuses[nextStatus],
        ),
      )
    } catch (error) {
      setFarmerIncomingError(
        error instanceof Error && error.message
          ? error.message
          : t.validation.authGenericError,
      )
    } finally {
      setUpdatingOrderItemId(null)
    }
  }

  const handleReorder = (order: OrderRecord) => {
    let addedCount = 0
    setCartItems((prev) => {
      const next = [...prev]
      for (const snap of order.items) {
        const liveProduct = products.find((p) => p.id === snap.productId)
        if (!liveProduct || liveProduct.availability === 'out-of-stock') continue
        addedCount += 1
        const existingIndex = next.findIndex((i) => i.product.id === liveProduct.id)
        if (existingIndex >= 0) {
          next[existingIndex] = {
            ...next[existingIndex],
            quantityKg: Math.min(
              next[existingIndex].quantityKg + snap.quantityKg,
              liveProduct.stockKg,
            ),
          }
        } else {
          next.push({
            product: liveProduct,
            quantityKg: Math.min(snap.quantityKg, liveProduct.stockKg),
          })
        }
      }
      return next
    })

    if (addedCount > 0) {
      setIsCartOpen(true)
      showToast(t.toasts.reordered(addedCount, order.id))
    } else {
      showToast(t.toasts.reorderUnavailable)
    }
  }

  const clearProductFeedback = useCallback(() => {
    setProductError(null)
  }, [])

  const handleSaveFarmerProduct = async (
    payload: FarmerProductSavePayload,
  ): Promise<boolean> => {
    setProductError(null)

    // Guest preview mode preserves local showcase functionality only when explicitly enabled
    if (!session?.user) {
      if (!demoSampleMode) {
        setProductError(t.farmerSignInPromptDesc)
        return false
      }
      const safeStock = Math.max(0, Math.floor(payload.input.stockQty))
      const safePrice = Math.max(1, Number(payload.input.price) || 40)
      const safeMrp = Math.max(safePrice, Number(payload.input.mrp) || safePrice)
      const safeBulk = Math.max(
        1,
        Number(payload.input.bulkPrice) || Math.round(safePrice * 0.85),
      )
      const previewUrl = payload.imageFile
        ? URL.createObjectURL(payload.imageFile)
        : (payload.input.imageUrl ?? '')

      const existing = payload.productId
        ? products.find((p) => p.id === payload.productId)
        : undefined

      const nextPreview: Product = {
        id: existing?.id ?? `prod-custom-${Date.now()}`,
        name: payload.input.name.trim(),
        category: payload.input.category,
        pricePerKg: safePrice,
        mrpPerKg: safeMrp,
        bulkPricePerKg: safeBulk,
        minBulkKg: Math.max(1, Math.floor(payload.input.minBulkQty ?? 10)),
        unit: payload.input.unit,
        unitLabel: formatUnitLabel(payload.input.unit),
        farmerName: existing?.farmerName ?? farmerProfile.farmerName,
        farmName: existing?.farmName ?? farmerProfile.farmName,
        farmerVerified: true,
        location: payload.input.location.trim(),
        availability: deriveAvailabilityFromStock(safeStock),
        stockKg: safeStock,
        harvestDate: payload.input.harvestDate ?? null,
        harvestWindow: payload.input.harvestWindow?.trim() || 'Fresh Harvest',
        grade: payload.input.grade?.trim() || 'Grade A',
        description:
          payload.input.description.trim() || 'Fresh farm-direct agricultural produce.',
        image: previewUrl,
        imageAlt: `${payload.input.name.trim()} - ${farmerProfile.farmerName}`,
        isActive: payload.input.isActive ?? true,
        isSamplePreview: true,
      }

      if (payload.productId) {
        setProducts((prev) =>
          prev.map((p) => (p.id === nextPreview.id ? nextPreview : p)),
        )
        setCartItems((prev) =>
          prev.map((item) =>
            item.product.id === nextPreview.id
              ? { ...item, product: nextPreview }
              : item,
          ),
        )
        showToast(t.toasts.productUpdated(nextPreview.name))
      } else {
        setProducts((prev) => [nextPreview, ...prev])
        showToast(t.toasts.productPublished(nextPreview.name))
      }
      return true
    }

    if (!authAccount?.hasFarmerProfile || !authAccount.farmerProfileId) {
      setProductError(t.farmerRegistrationRequiredListings)
      return false
    }

    if (!canManageLiveFarmerProducts(authAccount, { requireProfileId: true })) {
      setProductError(
        authAccount.farmerVerificationStatus === 'rejected'
          ? t.farmerProductRejectedNotice
          : t.farmerProductPendingNotice,
      )
      return false
    }

    setProductSubmitting(true)
    try {
      let resolvedImageUrl = (payload.input.imageUrl ?? '').trim()
      if (payload.imageFile) {
        resolvedImageUrl = await farmerProductService.uploadProductImage(
          session.user.id,
          payload.imageFile,
        )
      }

      if (!resolvedImageUrl) {
        setProductError(t.validation.requiredProductImage)
        return false
      }

      const fullInput: FarmerProductInput = {
        ...payload.input,
        imageUrl: resolvedImageUrl,
      }
      const farmerInfo = {
        farmerName: farmerProfile.farmerName || authAccount.fullName,
        farmName: farmerProfile.farmName,
        isVerified:
          authAccount.farmerVerificationStatus === 'approved' &&
          Boolean(authAccount.isFarmerVerified),
      }

      if (payload.productId) {
        const updated = await farmerProductService.updateFarmerProduct(
          payload.productId,
          session.user.id,
          authAccount.farmerProfileId,
          fullInput,
          farmerInfo,
          payload.previousImageUrl,
        )
        setFarmerProducts((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        )
        setCartItems((prev) =>
          prev.map((item) =>
            item.product.id === updated.id ? { ...item, product: updated } : item,
          ),
        )
        showToast(t.toasts.productUpdated(updated.name))
      } else {
        const created = await farmerProductService.createFarmerProduct(
          authAccount.farmerProfileId,
          fullInput,
          farmerInfo,
        )
        setFarmerProducts((prev) => [created, ...prev])
        showToast(t.toasts.productPublished(created.name))
      }

      await loadPublicVerifiedProducts()
      return true
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : t.validation.authGenericError
      setProductError(message)
      return false
    } finally {
      setProductSubmitting(false)
    }
  }

  const handleUpdateFarmerStockAndPrice = async (
    product: Product,
    updates: { stockQty: number; price: number; isActive?: boolean },
  ): Promise<boolean> => {
    setProductError(null)
    const safeStock = Math.max(0, Math.floor(updates.stockQty))

    if (!session?.user) {
      if (!demoSampleMode) {
        setProductError(t.farmerSignInPromptDesc)
        return false
      }
      const updatedPreview: Product = {
        ...product,
        stockKg: safeStock,
        pricePerKg: Math.max(1, updates.price),
        mrpPerKg: Math.max(product.mrpPerKg, updates.price),
        availability: deriveAvailabilityFromStock(safeStock),
        isActive: updates.isActive ?? product.isActive ?? true,
      }
      setProducts((prev) =>
        prev.map((p) => (p.id === updatedPreview.id ? updatedPreview : p)),
      )
      setCartItems((prev) =>
        prev.map((item) =>
          item.product.id === updatedPreview.id
            ? { ...item, product: updatedPreview }
            : item,
        ),
      )
      showToast(t.toasts.productStockUpdated(product.name, safeStock))
      return true
    }

    if (!authAccount?.hasFarmerProfile || !authAccount.farmerProfileId) {
      setProductError(t.farmerRegistrationRequiredListings)
      return false
    }

    if (!canManageLiveFarmerProducts(authAccount, { requireProfileId: true })) {
      setProductError(
        authAccount.farmerVerificationStatus === 'rejected'
          ? t.farmerProductRejectedNotice
          : t.farmerProductPendingNotice,
      )
      return false
    }

    setProductSubmitting(true)
    try {
      const updated = await farmerProductService.updateFarmerProductStockAndPrice(
        product.id,
        authAccount.farmerProfileId,
        {
          stockQty: safeStock,
          price: updates.price,
          mrp: product.mrpPerKg,
          isActive: updates.isActive,
        },
        {
          farmerName: farmerProfile.farmerName || authAccount.fullName,
          farmName: farmerProfile.farmName,
          isVerified:
            authAccount.farmerVerificationStatus === 'approved' &&
            Boolean(authAccount.isFarmerVerified),
        },
      )
      setFarmerProducts((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      )
      setCartItems((prev) =>
        prev.map((item) =>
          item.product.id === updated.id ? { ...item, product: updated } : item,
        ),
      )
      await loadPublicVerifiedProducts()
      showToast(t.toasts.productStockUpdated(updated.name, updated.stockKg))
      return true
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : t.validation.authGenericError
      setProductError(message)
      return false
    } finally {
      setProductSubmitting(false)
    }
  }

  const handleDeleteProduct = async (productId: string) => {
    setProductError(null)

    if (!session?.user) {
      if (!demoSampleMode) {
        setProductError(t.farmerSignInPromptDesc)
        return
      }
      const target = products.find((p) => p.id === productId)
      const displayName = target ? getLocalizedProduct(target, language).name : ''
      setProducts((prev) => prev.filter((p) => p.id !== productId))
      setCartItems((prev) => prev.filter((item) => item.product.id !== productId))
      showToast(t.toasts.productDeleted(displayName))
      return
    }

    if (!authAccount?.hasFarmerProfile || !authAccount.farmerProfileId) {
      setProductError(t.farmerRegistrationRequiredListings)
      return
    }

    const target = farmerProducts.find((p) => p.id === productId)
    setProductSubmitting(true)
    try {
      await farmerProductService.deleteFarmerProduct(
        productId,
        session.user.id,
        authAccount.farmerProfileId,
        target?.image,
      )
      setFarmerProducts((prev) => prev.filter((p) => p.id !== productId))
      setCartItems((prev) => prev.filter((item) => item.product.id !== productId))
      await loadPublicVerifiedProducts()
      showToast(t.toasts.productDeleted(target?.name ?? ''))
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : t.validation.authGenericError
      setProductError(message)
    } finally {
      setProductSubmitting(false)
    }
  }

  const handleUpdateOrderStatus = (orderId: string, nextStatus: OrderStatus) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: nextStatus,
              paymentStatus:
                nextStatus === 'delivered'
                  ? 'paid'
                  : (o.paymentStatus ?? 'pending'),
              paidAt:
                nextStatus === 'delivered'
                  ? (o.paidAt ?? new Date().toISOString())
                  : (o.paidAt ?? null),
            }
          : o,
      ),
    )
    showToast(t.toasts.orderStatusUpdated(orderId, t.orderStatuses[nextStatus]))
  }

  const clearFarmerFeedback = useCallback(() => {
    setFarmerError(null)
    setFarmerSuccess(null)
  }, [])

  const handleSubmitFarmerOnboarding = async (next: FarmerProfile): Promise<boolean> => {
    setFarmerError(null)
    setFarmerSuccess(null)

    if (!session?.user) {
      setFarmerProfile(next)
      setFarmerSuccess(t.toasts.farmerProfileSaved)
      showToast(t.toasts.farmerProfileSaved)
      return true
    }

    const mode: 'register' | 'update' = authAccount?.hasFarmerProfile ? 'update' : 'register'
    setFarmerSubmitting(true)
    try {
      const result = await submitFarmerOnboarding(mode, next)
      setFarmerProfile(result.farmerProfile)
      setAuthAccount((prev) =>
        prev
          ? {
              ...prev,
              role: mode === 'register' ? 'farmer' : prev.role,
              defaultSegment: mode === 'register' ? 'household' : prev.defaultSegment,
              hasFarmerProfile: true,
              farmerProfileId: result.farmerProfileId ?? prev.farmerProfileId,
              farmerVerificationStatus: result.verificationStatus,
              isFarmerVerified: result.isVerified,
            }
          : prev,
      )
      if (mode === 'register') {
        setCustomerProfile((prev) => ({
          ...prev,
          defaultSegment: 'household',
        }))
      }
      const successMessage =
        mode === 'register'
          ? t.toasts.farmerRegisteredPending
          : t.toasts.farmerProfileUpdatedDb
      setFarmerSuccess(successMessage)
      showToast(successMessage)
      return true
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Unable to save farmer registration right now.'
      setFarmerError(message)
      return false
    } finally {
      setFarmerSubmitting(false)
    }
  }

  const handleOpenAuth = (mode: AuthModalMode, role: UserRole = 'buyer') => {
    setAuthModal({ isOpen: true, mode, role })
  }

  const handleSignOut = async () => {
    if (isSigningOut) return
    setIsSigningOut(true)
    try {
      const { error } = await supabase.auth.signOut()
      if (error) {
        showToast(t.toasts.authSignOutError)
        return
      }
      previousUserIdRef.current = null
      setLastAuthEvent('SIGNED_OUT')
      setSession(null)
      applySignedOutState()
      showToast(t.toasts.authSignedOut)
    } catch {
      showToast(t.toasts.authSignOutError)
    } finally {
      setIsSigningOut(false)
    }
  }

  const clearCustomerProfileFeedback = useCallback(() => {
    setCustomerProfileError(null)
    setCustomerProfileSuccess(null)
  }, [])

  const handleSaveCustomerProfile = async (next: CustomerProfile): Promise<boolean> => {
    setCustomerProfileError(null)
    setCustomerProfileSuccess(null)

    if (!session?.user) {
      setCustomerProfile(next)
      setCustomerProfileSuccess(t.toasts.buyerProfileSaved)
      showToast(t.toasts.buyerProfileSaved)
      return true
    }

    const accountRole = authAccount?.role ?? 'customer'
    const isBizVerified = Boolean(
      authAccount?.isBusinessVerified &&
        authAccount.businessVerificationStatus === 'approved',
    )
    const safeSegment = normalizeSegment(next.defaultSegment, accountRole, isBizVerified)

    setCustomerProfileSubmitting(true)
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({
          full_name: next.fullName.trim(),
          phone: next.phone.trim() || null,
          email: next.email.trim() || null,
          business_name: next.businessName.trim() || null,
          default_segment: safeSegment,
          preferred_language: language,
          city: next.city.trim() || null,
        })
        .eq('id', session.user.id)
        .select('id, full_name, phone, email, business_name, default_segment, city')
        .single()

      if (error || !data) {
        const message = error?.message?.trim()
          ? `${t.profileSaveError} (${error.message})`
          : t.profileSaveError
        setCustomerProfileError(message)
        return false
      }

      const savedProfile: CustomerProfile = {
        ...next,
        fullName:
          typeof data.full_name === 'string' ? data.full_name : next.fullName.trim(),
        phone: typeof data.phone === 'string' ? data.phone : next.phone.trim(),
        email: typeof data.email === 'string' ? data.email : next.email.trim(),
        businessName:
          typeof data.business_name === 'string'
            ? data.business_name
            : next.businessName.trim(),
        city: typeof data.city === 'string' ? data.city : next.city.trim(),
        defaultSegment: normalizeSegment(
          data.default_segment,
          accountRole,
          isBizVerified,
        ),
      }

      setCustomerProfile(savedProfile)
      setAuthAccount((prev) =>
        prev
          ? {
              ...prev,
              fullName: savedProfile.fullName,
              phone: savedProfile.phone,
              email: savedProfile.email || prev.email,
              businessName: savedProfile.businessName,
              city: savedProfile.city,
              defaultSegment: savedProfile.defaultSegment,
            }
          : prev,
      )
      setCustomerProfileSuccess(t.profileSaveSuccessDb)
      showToast(t.profileSaveSuccessDb)
      return true
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? `${t.profileSaveError} (${error.message})`
          : t.profileSaveError
      setCustomerProfileError(message)
      return false
    } finally {
      setCustomerProfileSubmitting(false)
    }
  }

  const clearEmailConsentFeedback = useCallback(() => {
    setEmailConsentError(null)
    setEmailConsentSuccess(null)
  }, [])

  const handleUpdateEmailConsent = async (nextEnabled: boolean): Promise<boolean> => {
    if (!session?.user) {
      setEmailConsentError(t.emailConsentSignInNotice)
      return false
    }

    setEmailConsentUpdating(true)
    setEmailConsentError(null)
    setEmailConsentSuccess(null)

    try {
      const updated = await emailConsentService.updateOwnEmailConsent(
        nextEnabled,
        session.user.id,
      )
      setAuthAccount((prev) =>
        prev && prev.userId === session.user.id
          ? {
              ...prev,
              emailNotificationsEnabled: updated.enabled,
              emailConsentUpdatedAt: updated.updatedAt,
            }
          : prev,
      )
      const feedback = updated.enabled
        ? t.emailConsentSavedOn
        : t.emailConsentSavedOff
      setEmailConsentSuccess(feedback)
      showToast(feedback)
      return true
    } catch (error) {
      const message = isEmailConsentError(error)
        ? error.message || t.emailConsentSaveError
        : error instanceof Error && error.message
          ? error.message
          : t.emailConsentSaveError
      setEmailConsentError(message)
      return false
    } finally {
      setEmailConsentUpdating(false)
    }
  }

  const handleRefreshAdminApplications = async () => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminError(t.adminAccessDeniedDesc)
      return
    }
    setAdminLoading(true)
    setAdminError(null)
    try {
      const apps = await adminVerificationService.listFarmerApplications(session.user)
      setAdminApplications(apps)
    } catch (error) {
      setAdminError(
        error instanceof Error && error.message ? error.message : t.adminServerSetupNotice,
      )
    } finally {
      setAdminLoading(false)
    }
  }

  const handleRefreshAdminInquiries = async () => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminInquiriesError(t.adminAccessDeniedDesc)
      return
    }
    setAdminInquiriesLoading(true)
    setAdminInquiriesError(null)
    try {
      const result = await adminInquiryService.listAllInquiries(session.user)
      setAdminBulkInquiries(result.bulkInquiries)
      setAdminContactInquiries(result.contactInquiries)
    } catch (error) {
      setAdminInquiriesError(
        error instanceof Error && error.message
          ? error.message
          : t.adminInquiriesServerSetupNotice,
      )
    } finally {
      setAdminInquiriesLoading(false)
    }
  }

  const handleUpdateAdminBulkInquiryStatus = async (
    inquiryId: string,
    status: BulkInquiryStatus,
  ): Promise<boolean> => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminInquiriesError(t.adminAccessDeniedDesc)
      return false
    }
    setAdminInquiriesSubmittingId(inquiryId)
    setAdminInquiriesError(null)
    try {
      const updated = await adminInquiryService.updateBulkInquiryStatus(
        session.user,
        { inquiryId, status },
      )
      setAdminBulkInquiries((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      )
      if (updated.userId === session.user.id) {
        setBulkInquiries((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        )
      }
      showToast(
        t.toasts.adminInquiryStatusUpdated(
          updated.businessName,
          t.bulkInquiryStatuses[updated.status],
        ),
      )
      return true
    } catch (error) {
      setAdminInquiriesError(
        error instanceof Error && error.message
          ? error.message
          : t.adminInquiriesServerSetupNotice,
      )
      return false
    } finally {
      setAdminInquiriesSubmittingId(null)
    }
  }

  const handleUpdateAdminContactInquiryStatus = async (
    inquiryId: string,
    status: ContactInquiryStatus,
  ): Promise<boolean> => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminInquiriesError(t.adminAccessDeniedDesc)
      return false
    }
    setAdminInquiriesSubmittingId(inquiryId)
    setAdminInquiriesError(null)
    try {
      const updated = await adminInquiryService.updateContactInquiryStatus(
        session.user,
        { inquiryId, status },
      )
      setAdminContactInquiries((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      )
      showToast(
        t.toasts.adminInquiryStatusUpdated(
          updated.fullName,
          t.contactInquiryStatuses[updated.status],
        ),
      )
      return true
    } catch (error) {
      setAdminInquiriesError(
        error instanceof Error && error.message
          ? error.message
          : t.adminInquiriesServerSetupNotice,
      )
      return false
    } finally {
      setAdminInquiriesSubmittingId(null)
    }
  }

  const handleVerifyFarmerApplication = async (
    farmerProfileId: string,
    decision: VerificationDecision,
    rejectionReason?: string,
  ): Promise<boolean> => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminError(t.adminAccessDeniedDesc)
      return false
    }
    setAdminSubmitting(true)
    setAdminError(null)
    try {
      const updated = await adminVerificationService.verifyFarmerApplication(
        session.user,
        {
          farmerProfileId,
          decision,
          rejectionReason,
        },
      )

      setAdminApplications((prev) =>
        prev.map((app) => (app.id === updated.id ? updated : app)),
      )

      if (decision === 'rejected' && rejectionReason) {
        setAdminRejectionNotes((prev) => ({
          ...prev,
          [updated.id]: rejectionReason.trim(),
        }))
      }

      if (authAccount?.farmerProfileId === updated.id) {
        setAuthAccount((prev) =>
          prev
            ? {
                ...prev,
                farmerVerificationStatus: updated.verificationStatus,
                isFarmerVerified: updated.isVerified,
                farmerRejectionReason: updated.rejectionReason,
              }
            : prev,
        )
        setFarmerProducts((prev) =>
          prev.map((product) => ({ ...product, farmerVerified: updated.isVerified })),
        )
      }

      await loadPublicVerifiedProducts()

      showToast(
        decision === 'approved'
          ? t.toasts.adminFarmerApproved(updated.farmName)
          : t.toasts.adminFarmerRejected(updated.farmName),
      )
      return true
    } catch (error) {
      setAdminError(
        error instanceof Error && error.message ? error.message : t.adminServerSetupNotice,
      )
      return false
    } finally {
      setAdminSubmitting(false)
    }
  }

  const handleRefreshAdminBusinesses = async () => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminBusinessError(t.adminAccessDeniedDesc)
      return
    }
    setAdminBusinessLoading(true)
    setAdminBusinessError(null)
    try {
      const businesses = await adminVerificationService.listBusinessApplications(
        session.user,
      )
      setAdminBusinesses(businesses)
    } catch (error) {
      setAdminBusinessError(
        error instanceof Error && error.message ? error.message : t.adminServerSetupNotice,
      )
    } finally {
      setAdminBusinessLoading(false)
    }
  }

  const handleVerifyBusinessApplication = async (
    profileId: string,
    decision: VerificationDecision,
    rejectionReason?: string,
  ): Promise<boolean> => {
    if (!session?.user || !isAuthorizedAdminUser(session.user)) {
      setAdminBusinessError(t.adminAccessDeniedDesc)
      return false
    }
    setAdminBusinessSubmitting(true)
    setAdminBusinessError(null)
    try {
      const updated = await adminVerificationService.verifyBusinessApplication(
        session.user,
        {
          profileId,
          decision,
          rejectionReason,
        },
      )

      setAdminBusinesses((prev) =>
        prev.map((biz) => (biz.id === updated.id ? updated : biz)),
      )

      if (authAccount?.userId === updated.id) {
        const nextSegment = normalizeSegment(
          updated.isBusinessVerified
            ? updated.role === 'restaurant'
              ? 'horeca'
              : 'retailer'
            : 'household',
          updated.role,
          updated.isBusinessVerified,
        )
        setAuthAccount((prev) =>
          prev
            ? {
                ...prev,
                businessVerificationStatus: updated.businessVerificationStatus,
                isBusinessVerified: updated.isBusinessVerified,
                businessRejectionReason: updated.rejectionReason,
                defaultSegment: nextSegment,
              }
            : prev,
        )
        setCustomerProfile((prev) => ({
          ...prev,
          defaultSegment: nextSegment,
        }))
      }

      showToast(
        decision === 'approved'
          ? t.toasts.adminBusinessApproved(updated.businessName)
          : t.toasts.adminBusinessRejected(updated.businessName),
      )
      return true
    } catch (error) {
      setAdminBusinessError(
        error instanceof Error && error.message ? error.message : t.adminServerSetupNotice,
      )
      return false
    } finally {
      setAdminBusinessSubmitting(false)
    }
  }

  const activeUserId = session?.user?.id ?? null

  useEffect(() => {
    activeNotificationUserRef.current = activeUserId

    if (!activeUserId) {
      if (notificationRefreshTimerRef.current !== null) {
        window.clearTimeout(notificationRefreshTimerRef.current)
        notificationRefreshTimerRef.current = null
      }
      notificationsPageRef.current = 1
      return
    }

    const initialLoadTimer = window.setTimeout(() => {
      if (activeNotificationUserRef.current === activeUserId) {
        void loadNotificationsForUser(activeUserId, { background: false })
      }
    }, 0)

    const realtimeSubscription = subscribeToUserNotifications({
      client: supabase,
      userId: activeUserId,
      onNotificationChange: () => {
        if (activeNotificationUserRef.current !== activeUserId) {
          return
        }
        if (notificationRefreshTimerRef.current !== null) {
          window.clearTimeout(notificationRefreshTimerRef.current)
        }
        notificationRefreshTimerRef.current = window.setTimeout(() => {
          notificationRefreshTimerRef.current = null
          if (activeNotificationUserRef.current === activeUserId) {
            void loadNotificationsForUser(activeUserId, {
              background: true,
              preserveLoadedDepth: true,
            })
          }
        }, 150)
      },
    })

    return () => {
      window.clearTimeout(initialLoadTimer)
      if (notificationRefreshTimerRef.current !== null) {
        window.clearTimeout(notificationRefreshTimerRef.current)
        notificationRefreshTimerRef.current = null
      }
      realtimeSubscription.unsubscribe()
    }
  }, [activeUserId, loadNotificationsForUser])

  const handleOpenNotifications = useCallback(() => {
    if (isNotificationsOpen) {
      setIsNotificationsOpen(false)
      return
    }
    setIsNotificationsOpen(true)
    if (activeUserId && (notifications.length === 0 || notificationsError)) {
      void loadNotificationsForUser(activeUserId, { background: false })
    }
  }, [
    activeUserId,
    isNotificationsOpen,
    loadNotificationsForUser,
    notifications.length,
    notificationsError,
  ])

  const handleRefreshNotifications = useCallback(() => {
    if (!activeUserId) return
    void loadNotificationsForUser(activeUserId, {
      background: false,
      preserveLoadedDepth: notificationsPageRef.current > 1,
    })
  }, [activeUserId, loadNotificationsForUser])

  const handleLoadMoreNotifications = useCallback(async () => {
    if (!activeUserId || !notificationsHasMore || notificationsLoadingMore) {
      return
    }

    const nextPage = notificationsPage + 1
    setNotificationsLoadingMore(true)
    setNotificationsError(null)
    try {
      const pageResult = await notificationService.getNotifications({
        page: nextPage,
        pageSize: DEFAULT_NOTIFICATION_PAGE_SIZE,
      })

      if (activeNotificationUserRef.current !== activeUserId) {
        return
      }

      notificationsPageRef.current = nextPage
      setNotifications((prev) => appendNotificationPageItems(prev, pageResult.items))
      setNotificationsPage(nextPage)
      setNotificationsHasMore(pageResult.hasMore)
    } catch (error) {
      if (activeNotificationUserRef.current !== activeUserId) {
        return
      }
      const isSessionErr =
        isNotificationServiceError(error) &&
        (error.code === 'SESSION_EXPIRED' || error.code === 'UNAUTHENTICATED')
      setNotificationsSessionExpired(isSessionErr)
      setNotificationsError(
        error instanceof Error && error.message
          ? error.message
          : TRANSLATIONS[languageRef.current].notifications.errorTitle,
      )
    } finally {
      if (activeNotificationUserRef.current === activeUserId) {
        setNotificationsLoadingMore(false)
      }
    }
  }, [activeUserId, notificationsHasMore, notificationsLoadingMore, notificationsPage])

  const handleMarkNotificationAsRead = useCallback(
    async (notificationId: string) => {
      if (!activeUserId || markingNotificationId || markingAllNotifications) {
        return
      }
      const targetWasUnread = notifications.some(
        (item) => item.id === notificationId && !item.isRead,
      )
      setMarkingNotificationId(notificationId)
      setNotificationsError(null)
      try {
        const updated = await notificationService.markNotificationAsRead(notificationId)
        if (activeNotificationUserRef.current !== activeUserId) {
          return
        }
        setNotifications((prev) => mergeNotificationRecord(prev, updated))
        if (targetWasUnread) {
          setNotificationsUnreadCount((prev) => Math.max(0, prev - 1))
        }
        showToast(TRANSLATIONS[languageRef.current].notifications.markReadToast)
      } catch (error) {
        if (activeNotificationUserRef.current !== activeUserId) {
          return
        }
        const isSessionErr =
          isNotificationServiceError(error) &&
          (error.code === 'SESSION_EXPIRED' || error.code === 'UNAUTHENTICATED')
        setNotificationsSessionExpired(isSessionErr)
        setNotificationsError(
          error instanceof Error && error.message
            ? error.message
            : TRANSLATIONS[languageRef.current].notifications.errorTitle,
        )
      } finally {
        setMarkingNotificationId(null)
      }
    },
    [activeUserId, markingAllNotifications, markingNotificationId, notifications, showToast],
  )

  const handleMarkAllNotificationsAsRead = useCallback(async () => {
    if (!activeUserId || markingAllNotifications) {
      return
    }
    setMarkingAllNotifications(true)
    setNotificationsError(null)
    try {
      const markedCount = await notificationService.markAllNotificationsAsRead()
      if (activeNotificationUserRef.current !== activeUserId) {
        return
      }
      setNotifications((prev) => markAllLocalNotificationsRead(prev))
      setNotificationsUnreadCount(0)
      showToast(
        TRANSLATIONS[languageRef.current].notifications.markAllReadToast(markedCount),
      )
    } catch (error) {
      if (activeNotificationUserRef.current !== activeUserId) {
        return
      }
      const isSessionErr =
        isNotificationServiceError(error) &&
        (error.code === 'SESSION_EXPIRED' || error.code === 'UNAUTHENTICATED')
      setNotificationsSessionExpired(isSessionErr)
      setNotificationsError(
        error instanceof Error && error.message
          ? error.message
          : TRANSLATIONS[languageRef.current].notifications.errorTitle,
      )
    } finally {
      setMarkingAllNotifications(false)
    }
  }, [activeUserId, markingAllNotifications, showToast])

  const isBusinessVerified = Boolean(
    authAccount?.isBusinessVerified &&
      authAccount.businessVerificationStatus === 'approved',
  )

  const currentEffectiveSegment: BuyerSegment = authAccount
    ? resolveEffectiveBuyerSegment(
        authAccount.role,
        customerProfile.defaultSegment,
        isBusinessVerified,
      )
    : 'household'

  const isBusinessWholesaleEligible = evaluateBulkProcurementEligibility({
    isAuthenticated: Boolean(authAccount),
    accountRole: authAccount?.role,
    isBusinessVerified: authAccount?.isBusinessVerified,
    businessVerificationStatus: authAccount?.businessVerificationStatus,
  }).eligibleForWholesalePricing

  const totalCartItems = cartItems.reduce((sum, item) => sum + item.quantityKg, 0)
  const cartSubtotal = marketplaceSampleService.calculateCartTotal(
    cartItems,
    currentEffectiveSegment,
  )

  return (
    <div className="app-shell" data-auth-event={lastAuthEvent ?? undefined}>
      <Header
        location={selectedLocation}
        language={language}
        activeView={activeView}
        searchQuery={searchQuery}
        cartCount={totalCartItems}
        cartSubtotal={cartSubtotal}
        ordersCount={orders.length}
        unreadNotificationsCount={notificationsUnreadCount}
        isNotificationsOpen={isNotificationsOpen}
        authUserLabel={authAccount?.fullName ?? null}
        isAuthenticated={Boolean(session)}
        isAdmin={Boolean(authAccount?.isAdmin)}
        onLanguageChange={handleLanguageChange}
        onNavigateView={handleNavigateView}
        onSearchChange={setSearchQuery}
        onOpenLocation={() => setIsLocationOpen(true)}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenNotifications={handleOpenNotifications}
      />

      <main>
        {activeView === 'storefront' && (
          <>
            <Hero
              language={language}
              etaMinutes={selectedLocation.etaMinutes}
              onOpenFarmerHub={() => handleNavigateView('farmer')}
            />

            <Categories
              categories={CATEGORIES}
              language={language}
              selectedCategory={selectedCategory}
              onSelectCategory={handleSelectCategory}
            />

            <Marketplace
              products={products}
              catalogLoading={catalogLoading}
              catalogError={catalogError}
              language={language}
              selectedCategory={selectedCategory}
              searchQuery={searchQuery}
              etaMinutes={selectedLocation.etaMinutes}
              cartItems={cartItems}
              onCategoryChange={setSelectedCategory}
              onSearchChange={setSearchQuery}
              onRefreshCatalog={() => {
                void loadPublicVerifiedProducts()
              }}
              onOpenFarmerHub={() => handleNavigateView('farmer')}
              onOpenProductDetail={setDetailProduct}
              onAddToCart={(product) => handleAddQuantityToCart(product, 1)}
              onUpdateQuantity={handleUpdateQuantity}
            />

            <WhyFasalya pillars={VALUE_PILLARS} language={language} />

            <HowItWorks steps={HOW_IT_WORKS_STEPS} language={language} />

            <FarmerPromotion
              language={language}
              onStartSelling={() => handleNavigateView('farmer')}
            />

            <ContactSection language={language} onNotify={showToast} />
          </>
        )}

        {activeView !== 'storefront' && (
          <ViewErrorBoundary
            key={activeView}
            retryLabel={t.notifications.retryBtn}
            backLabel={t.navStore}
            onBack={() => handleNavigateView('storefront')}
          >
            <Suspense fallback={<PageLoadingFallback label={t.pageLoadingLabel} />}>
              {activeView === 'bulk' && (
                <BulkProcurementView
                  products={products}
                  language={language}
                  authUser={authAccount}
                  bulkInquiries={bulkInquiries}
                  bulkInquiriesLoading={bulkInquiriesLoading}
                  bulkInquiriesError={bulkInquiriesError}
                  onRefreshBulkInquiries={() => {
                    if (authAccount?.userId) {
                      void loadMyBulkInquiries(authAccount.userId, true)
                    }
                  }}
                  onOpenAuth={handleOpenAuth}
                  onAddBulkToCart={handleAddBulkToCart}
                  onOpenProductDetail={setDetailProduct}
                  onNotify={showToast}
                />
              )}

              {activeView === 'orders' && (
                <OrdersView
                  orders={orders}
                  ordersLoading={ordersLoading}
                  cancellingOrderId={cancellingOrderId}
                  orderActionError={orderActionError}
                  language={language}
                  onReorder={handleReorder}
                  onCancelOrder={handleCancelBuyerOrder}
                  onBrowseMarketplace={() => handleNavigateView('storefront')}
                />
              )}

              {activeView === 'farmer' && (
                <FarmerDashboardView
                  products={authAccount ? farmerProducts : demoSampleMode ? products : []}
                  productsLoading={farmerProductsLoading}
                  orders={authAccount ? orders : demoSampleMode ? orders : []}
                  incomingOrders={farmerIncomingOrders}
                  incomingOrdersLoading={farmerIncomingLoading}
                  updatingOrderItemId={updatingOrderItemId}
                  incomingOrdersError={farmerIncomingError}
                  farmerProfile={farmerProfile}
                  authUser={authAccount}
                  authLoading={authLoading}
                  farmerSubmitting={farmerSubmitting}
                  farmerError={farmerError}
                  farmerSuccess={farmerSuccess}
                  productSubmitting={productSubmitting}
                  productError={productError}
                  allowGuestPreview={demoSampleMode}
                  language={language}
                  onClearFarmerFeedback={clearFarmerFeedback}
                  onClearProductFeedback={clearProductFeedback}
                  onSubmitFarmerOnboarding={handleSubmitFarmerOnboarding}
                  onOpenAuth={handleOpenAuth}
                  onSaveProduct={handleSaveFarmerProduct}
                  onUpdateStockAndPrice={handleUpdateFarmerStockAndPrice}
                  onDeleteProduct={handleDeleteProduct}
                  onUpdateOrderStatus={handleUpdateOrderStatus}
                  onUpdateOrderItemStatus={handleUpdateFarmerOrderItemStatus}
                />
              )}

              {activeView === 'profile' && (
                <ProfileView
                  key={authAccount?.userId ?? 'guest'}
                  customerProfile={customerProfile}
                  farmerProfile={farmerProfile}
                  authUser={authAccount}
                  authLoading={authLoading}
                  isSigningOut={isSigningOut}
                  farmerSubmitting={farmerSubmitting}
                  farmerError={farmerError}
                  farmerSuccess={farmerSuccess}
                  customerProfileSubmitting={customerProfileSubmitting}
                  customerProfileError={customerProfileError}
                  customerProfileSuccess={customerProfileSuccess}
                  savedAddresses={savedAddresses}
                  addressesLoading={addressesLoading}
                  addressSubmitting={addressSubmitting}
                  addressError={addressError}
                  emailConsentUpdating={emailConsentUpdating}
                  emailConsentError={emailConsentError}
                  emailConsentSuccess={emailConsentSuccess}
                  language={language}
                  onClearFarmerFeedback={clearFarmerFeedback}
                  onClearCustomerProfileFeedback={clearCustomerProfileFeedback}
                  onClearAddressFeedback={clearAddressFeedback}
                  onClearEmailConsentFeedback={clearEmailConsentFeedback}
                  onUpdateEmailConsent={handleUpdateEmailConsent}
                  onCreateAddress={handleCreateAddress}
                  onUpdateAddress={handleUpdateAddress}
                  onSetDefaultAddress={handleSetDefaultAddress}
                  onDeleteAddress={handleDeleteAddress}
                  onUpdateCustomerProfile={handleSaveCustomerProfile}
                  onUpdateFarmerProfile={handleSubmitFarmerOnboarding}
                  onLanguageChange={handleLanguageChange}
                  onNavigateView={handleNavigateView}
                  onOpenAuth={handleOpenAuth}
                  onSignOut={handleSignOut}
                />
              )}

              {activeView === 'admin' && (
                <AdminDashboardView
                  applications={adminApplications}
                  businessApplications={adminBusinesses}
                  loading={adminLoading}
                  businessLoading={adminBusinessLoading}
                  submitting={adminSubmitting}
                  businessSubmitting={adminBusinessSubmitting}
                  error={adminError}
                  businessError={adminBusinessError}
                  rejectionNotes={adminRejectionNotes}
                  bulkInquiries={adminBulkInquiries}
                  contactInquiries={adminContactInquiries}
                  inquiriesLoading={adminInquiriesLoading}
                  inquiriesSubmittingId={adminInquiriesSubmittingId}
                  inquiriesError={adminInquiriesError}
                  authUser={authAccount}
                  authLoading={authLoading}
                  language={language}
                  onRefresh={handleRefreshAdminApplications}
                  onRefreshBusinesses={handleRefreshAdminBusinesses}
                  onRefreshInquiries={handleRefreshAdminInquiries}
                  onVerifyFarmer={handleVerifyFarmerApplication}
                  onVerifyBusiness={handleVerifyBusinessApplication}
                  onUpdateBulkInquiryStatus={handleUpdateAdminBulkInquiryStatus}
                  onUpdateContactInquiryStatus={handleUpdateAdminContactInquiryStatus}
                  onOpenAuth={handleOpenAuth}
                  onBackToStorefront={() => handleNavigateView('storefront')}
                />
              )}

              {(activeView === 'privacy' ||
                activeView === 'terms' ||
                activeView === 'refund') && (
                <LegalView
                  docKind={activeView}
                  language={language}
                  onNavigateView={handleNavigateView}
                />
              )}

              {activeView === 'not-found' && (
                <NotFoundView
                  language={language}
                  onBackToStorefront={() => handleNavigateView('storefront')}
                />
              )}
            </Suspense>
          </ViewErrorBoundary>
        )}
      </main>

      <Footer
        language={language}
        onNavigateView={handleNavigateView}
        onOpenAuth={handleOpenAuth}
        onNotify={showToast}
      />

      <BottomNav
        activeTab={activeTab}
        language={language}
        cartCount={totalCartItems}
        cartSubtotal={cartSubtotal}
        onSelectTab={handleBottomTabSelect}
        onOpenCart={() => setIsCartOpen(true)}
      />

      {isCartOpen && (
        <ViewErrorBoundary
          variant="overlay"
          retryLabel={t.notifications.retryBtn}
          backLabel={t.notifications.closeAriaLabel}
          onBack={() => setIsCartOpen(false)}
        >
          <Suspense fallback={null}>
            <CartDrawer
              isOpen={isCartOpen}
              items={cartItems}
              location={selectedLocation}
              language={language}
              defaultBuyerName={
                currentEffectiveSegment === 'household'
                  ? customerProfile.fullName
                  : customerProfile.businessName || customerProfile.fullName
              }
              defaultSegment={currentEffectiveSegment}
              authUser={authAccount}
              savedAddresses={savedAddresses}
              allowGuestDemoCheckout={demoSampleMode}
              checkoutSubmitting={checkoutSubmitting}
              checkoutError={checkoutError}
              onClearCheckoutError={clearCheckoutError}
              onOpenAuth={handleOpenAuth}
              onSaveNewAddress={handleSaveNewAddressFromCart}
              onClose={() => setIsCartOpen(false)}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveItem}
              onRemoveSampleItems={handleRemoveSampleCartItems}
              onClearCart={handleClearCart}
              onPlaceOrder={handlePlaceOrder}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      <NotificationCentre
        isOpen={isNotificationsOpen}
        isAuthenticated={Boolean(session)}
        authLoading={authLoading}
        language={language}
        notifications={notifications}
        unreadCount={notificationsUnreadCount}
        hasMore={notificationsHasMore}
        loading={notificationsLoading}
        loadingMore={notificationsLoadingMore}
        error={notificationsError}
        sessionExpired={notificationsSessionExpired}
        markingId={markingNotificationId}
        markingAll={markingAllNotifications}
        onClose={() => setIsNotificationsOpen(false)}
        onRefresh={handleRefreshNotifications}
        onLoadMore={() => {
          void handleLoadMoreNotifications()
        }}
        onMarkAsRead={(notificationId) => {
          void handleMarkNotificationAsRead(notificationId)
        }}
        onMarkAllAsRead={() => {
          void handleMarkAllNotificationsAsRead()
        }}
        onOpenAuth={handleOpenAuth}
      />

      {detailProduct && (
        <ViewErrorBoundary
          variant="overlay"
          retryLabel={t.notifications.retryBtn}
          backLabel={t.notifications.closeAriaLabel}
          onBack={() => setDetailProduct(null)}
        >
          <Suspense fallback={null}>
            <ProductDetailModal
              product={detailProduct}
              language={language}
              etaMinutes={selectedLocation.etaMinutes}
              isBusinessWholesaleEligible={isBusinessWholesaleEligible}
              onClose={() => setDetailProduct(null)}
              onAddQuantityToCart={handleAddQuantityToCart}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {isLocationOpen && (
        <ViewErrorBoundary
          variant="overlay"
          retryLabel={t.notifications.retryBtn}
          backLabel={t.notifications.closeAriaLabel}
          onBack={() => setIsLocationOpen(false)}
        >
          <Suspense fallback={null}>
            <LocationModal
              locations={DELIVERY_LOCATIONS}
              selectedLocation={selectedLocation}
              language={language}
              onSelectLocation={(loc) => {
                setSelectedLocation(loc)
                const localizedLoc = t.locationCities[loc.id]
                showToast(
                  t.toasts.locationUpdated(localizedLoc?.area ?? loc.area, loc.etaMinutes),
                )
              }}
              onClose={() => setIsLocationOpen(false)}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {authModal.isOpen && (
        <ViewErrorBoundary
          variant="overlay"
          retryLabel={t.notifications.retryBtn}
          backLabel={t.notifications.closeAriaLabel}
          onBack={() => setAuthModal((prev) => ({ ...prev, isOpen: false }))}
        >
          <Suspense fallback={null}>
            <AuthModal
              key={`${authModal.mode}-${authModal.role}`}
              initialMode={authModal.mode}
              initialRole={authModal.role}
              language={language}
              onClose={() => setAuthModal((prev) => ({ ...prev, isOpen: false }))}
              onSuccess={showToast}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {toastMessage && (
        <div className="toast-banner" role="status" aria-live="polite">
          <CheckCircleIcon className="toast-banner__icon" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  )
}

export default App
