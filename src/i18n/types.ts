import type {
  AvailabilityStatus,
  BulkInquiryStatus,
  BuyerSegment,
  ContactInquiryStatus,
  LanguageCode,
  OrderStatus,
  ProductListingStatus,
  ProductUnit,
} from '../types/marketplace'

export interface LanguageOption {
  code: LanguageCode
  nativeLabel: string
  shortCode: string
}

export interface LocalizedProductContent {
  name: string
  description: string
  grade: string
  harvestWindow: string
  location: string
}

export interface TranslationDictionary {
  tagline: string
  deliveryIn: string
  mins: string
  kg: string
  perKg: string
  searchPlaceholder: string
  popularLabel: string
  popularTags: { query: string; label: string }[]
  navStore: string
  navCategories: string
  navBulk: string
  navOrders: string
  navFarmer: string
  navAccount: string
  navAdmin: string
  bulkDesktopSuffix: string
  myCart: string
  sampleDataBadge: string
  sampleDataNotice: string
  save: string
  cancel: string
  edit: string
  delete: string
  confirmDelete: string
  back: string
  clear: string
  apply: string
  close: string

  heroBadge: string
  heroTitle: string
  heroDesc: string
  heroCta: string
  sellerBannerPill: string
  sellerBannerTitle: string
  sellerBannerDesc: string
  sellerBannerCta: string

  shopByCategory: string
  categoriesHeading: string
  allProduce: string
  allLotsCount: string
  freshVegetables: string
  freshFruits: string
  grainsAndCrops: string
  categoryOrigins: {
    vegetables: string
    fruits: string
    grains: string
  }

  todaysHarvest: string
  freshPicksNearYou: string
  resultsFor: string
  itemsCountSuffix: string
  inStockOnly: string
  sortRelevance: string
  sortPriceAsc: string
  sortPriceDesc: string
  noMatchTitle: string
  noMatchDesc: string
  emptyMarketplaceTitle: string
  emptyMarketplaceDesc: string
  emptyMarketplaceRefreshBtn: string
  catalogLoadErrorDesc: string
  showAllProduce: string
  addBtn: string
  outBtn: string
  viewCart: string
  farmDirectSavings: string
  availability: Record<AvailabilityStatus, string>

  estPrefix: string
  growerLabel: string
  originLabel: string
  availableStockLabel: string
  outOfStockLabel: string
  retailTierLabel: string
  bulkTierLabel: string
  addQtyPrefix: string
  soldOutNotice: string

  whyFasalyaEyebrow: string
  whyFasalyaTitle: string
  whyFasalyaSubtitle: string
  statHigherValue: string
  statHigherLabel: string
  statTurnaroundValue: string
  statTurnaroundLabel: string
  pillars: {
    id: string
    title: string
    description: string
    metric: string
  }[]

  howItWorksEyebrow: string
  howItWorksTitle: string
  howItWorksSubtitle: string
  steps: {
    title: string
    description: string
    detail: string
  }[]

  farmerPromoEyebrow: string
  farmerPromoTitle: string
  farmerPromoDesc: string
  farmerPerks: string[]
  startSelling: string
  zeroOnboardingFee: string

  bulkEyebrow: string
  horecaHeroTitle: string
  horecaHeroDesc: string
  retailerHeroTitle: string
  retailerHeroDesc: string
  tabHoreca: string
  tabRetailer: string
  horecaPerks: [string, string]
  retailerPerks: [string, string]
  bulkTierPerk: string
  saveBulkBadgePrefix: string
  saveBulkBadgeSuffix: string
  retailRateLabel: string
  horecaRateLabel: string
  wholesaleRateLabel: string
  availShort: string
  addLotPrefix: string
  rfqHorecaTitle: string
  rfqRetailerTitle: string
  rfqSubtitle: string
  rfqHorecaNamePlaceholder: string
  rfqRetailerNamePlaceholder: string
  rfqPhonePlaceholder: string
  rfqVolumes: string[]
  rfqSubmitBtn: string
  roleRestaurantHotel: string
  labelBulkBusinessName: string
  labelContactName: string
  labelDailyVolume: string
  labelPreferredCategories: string
  labelBulkNotes: string
  myBulkInquiriesTitle: string
  bulkInquiriesLoading: string
  bulkInquiriesEmpty: string
  labelInquiryStatus: string
  bulkInquiryStatuses: Record<BulkInquiryStatus, string>
  businessAccountRequired: string
  minBulkQuantityLabel: string
  insufficientStockLabel: string
  bulkNoEligibleLots: string
  submissionSuccessLabel: string
  submissionFailedLabel: string

  ordersEyebrow: string
  ordersTitle: string
  ordersSubtitle: string
  filterAll: string
  filterActive: string
  filterDelivered: string
  filterCancelled: string
  ordersEmptyTitle: string
  ordersEmptyDesc: string
  exploreFreshBtn: string
  totalLabel: string
  reorderBtn: string
  cancelOrderBtn: string
  confirmCancelOrderBtn: string
  cancellingOrder: string
  cancelledNotice: string
  farmerRevenueLabel: string
  farmerEmptyOrdersTitle: string
  farmerEmptyOrdersDesc: string
  retailTag: string
  wholesaleTag: string
  segments: Record<BuyerSegment, string>
  orderStatuses: Record<OrderStatus, string>
  etaPrefix: string
  authCloseDialogAriaLabel: string
  commonDefaults: Record<string, string>
  sampleEtaDelivered: string
  sampleEtaArriving: string
  sampleEtaPending: string

  farmerEyebrow: string
  dashboardSuffix: string
  idLabel: string
  uploadProduceBtn: string
  kpiActiveListings: string
  kpiCatalogItemsSuffix: string
  kpiAvailableStock: string
  kpiLiveState: string
  kpiOpenOrders: string
  kpiBuyerTypes: string
  kpiSampleVolume: string
  kpiPreviewMetric: string
  tabProduceListings: string
  tabIncomingOrders: string
  formEditTitle: string
  formUploadTitle: string
  labelProductName: string
  placeholderProductName: string
  labelCategory: string
  labelRetailPrice: string
  labelMrp: string
  labelBulkPrice: string
  labelMinBulk: string
  labelStockKg: string
  labelAvailability: string
  labelHarvestWindow: string
  labelGrade: string
  labelFarmLocation: string
  labelImagePreset: string
  labelProductImageUpload: string
  uploadImageHint: string
  changeImageBtn: string
  labelUnit: string
  productUnits: Record<ProductUnit, string>
  labelHarvestDate: string
  labelActiveListing: string
  verifiedFarmerTag: string
  quickStockUpdateBtn: string
  pauseListingBtn: string
  resumeListingBtn: string
  productListingStatuses: Record<ProductListingStatus, string>
  emptyFarmerListingsTitle: string
  emptyFarmerListingsDesc: string
  farmerRegistrationRequiredListings: string
  farmerProductPendingNotice: string
  farmerProductRejectedNotice: string
  cropsCategoryOption: string
  labelDescription: string

  adminEyebrow: string
  adminTitle: string
  adminSubtitle: string
  adminRefreshBtn: string
  adminStatTotal: string
  adminStatPending: string
  adminStatApproved: string
  adminStatRejected: string
  adminSearchPlaceholder: string
  adminFilterAll: string
  adminEmptyTitle: string
  adminEmptyDesc: string
  adminApproveBtn: string
  adminRejectBtn: string
  adminConfirmApproveTitle: string
  adminConfirmRejectTitle: string
  adminConfirmApproveDesc: (farmName: string, farmerName: string) => string
  adminConfirmRejectDesc: (farmName: string, farmerName: string) => string
  adminRejectionReasonLabel: string
  adminRejectionReasonPlaceholder: string
  adminRejectionReasonRequired: string
  adminConfirmActionBtn: string
  adminAccessDeniedTitle: string
  adminAccessDeniedDesc: string
  adminSignInRequiredBtn: string
  adminLoadingApplications: string
  adminAppliedOnLabel: string
  adminPhoneLabel: string
  adminLocationLabel: string
  adminCropsLabel: string
  adminFpoLabel: string
  adminServerSetupNotice: string
  adminTabFarmers: string
  adminTabBusinesses: string
  adminTabInquiries: string
  adminBusinessSubtitle: string
  adminBusinessEmptyTitle: string
  adminBusinessEmptyDesc: string
  adminBusinessApproveBtn: string
  adminBusinessRejectBtn: string
  adminConfirmBusinessApproveTitle: string
  adminConfirmBusinessRejectTitle: string
  adminConfirmBusinessApproveDesc: (businessName: string, ownerName: string) => string
  adminConfirmBusinessRejectDesc: (businessName: string, ownerName: string) => string
  businessVerificationLabels: {
    pending: string
    approved: string
    rejected: string
  }
  businessPendingNotice: string
  businessApprovedNotice: string
  businessRejectedNotice: string
  businessWholesalePendingNotice: string
  profileSaving: string
  profileSaveSuccessDb: string
  profileSaveError: string
  sampleCheckoutBlockedTitle: string
  sampleCheckoutBlockedDesc: string
  removeSampleItemsBtn: string
  samplePreviewAddBlocked: string
  adminInquiriesSubtitle: string
  adminInquiriesSearchPlaceholder: string
  adminInquiriesTypeAll: string
  adminInquiriesTypeBulk: string
  adminInquiriesTypeContact: string
  adminInquiriesStatTotal: string
  adminInquiriesStatPending: string
  adminInquiriesLoading: string
  adminInquiriesEmptyTitle: string
  adminInquiriesEmptyDesc: string
  adminViewDetailsBtn: string
  adminSubmittedOnLabel: string
  adminUpdateStatusLabel: string
  adminInquiriesServerSetupNotice: string
  contactInquiryStatuses: Record<ContactInquiryStatus, string>
  btnSaveChanges: string
  btnPublishListing: string
  retailShort: string
  bulkShort: string
  orderTotalLabel: string
  completedLabel: string
  nextStatusActions: {
    confirmed: string
    packed: string
    'out-for-delivery': string
  }
  imagePresetLabels: Record<string, string>

  profileEyebrow: string
  profileTitle: string
  profileSubtitle: string
  loginModalBtn: string
  registerAccountBtn: string
  logoutBtn: string
  loggingOut: string
  signedInBadge: string
  guestModeBadge: string
  accountInfoTitle: string
  labelAuthEmail: string
  labelAccountRole: string
  labelSessionStatus: string
  sessionActiveLabel: string
  checkingSessionLabel: string
  farmerNotOnboardedNotice: string
  roleLabels: {
    customer: string
    farmer: string
    restaurant: string
    retailer: string
  }
  quickLinksTitle: string
  linkOrders: string
  linkBulk: string
  linkFarmer: string
  linkAdmin: string
  appLanguageTitle: string
  emailConsentTitle: string
  emailConsentOptionalBadge: string
  emailConsentDesc: string
  emailConsentToggleLabel: string
  emailConsentStatusOn: string
  emailConsentStatusOff: string
  emailConsentSaving: string
  emailConsentSignInNotice: string
  emailConsentSignInBtn: string
  emailConsentUpdatedLabel: string
  emailConsentDeliveryEmailLabel: string
  emailConsentSavedOn: string
  emailConsentSavedOff: string
  emailConsentSaveError: string
  tabCustomerProfile: string
  tabFarmerProfile: string
  labelFullName: string
  labelPhone: string
  labelEmail: string
  labelAccountType: string
  optHousehold: string
  optHoreca: string
  optRetailer: string
  labelBusinessName: string
  labelCity: string
  labelSavedAddress: string
  btnSaveBuyerProfile: string
  labelFarmerName: string
  labelFarmOrFpoName: string
  placeholderFarmName: string
  labelContactPhone: string
  labelFpoId: string
  placeholderFpoId: string
  labelDistrict: string
  placeholderDistrict: string
  labelState: string
  placeholderState: string
  labelPrimaryCrops: string
  btnSaveFarmerProfile: string
  labelVillage: string
  placeholderVillage: string
  labelFarmDetails: string
  placeholderFarmDetails: string
  farmerOnboardingTitle: string
  farmerOnboardingSubtitle: string
  farmerSignInPromptTitle: string
  farmerSignInPromptDesc: string
  farmerSignInCta: string
  btnSubmitFarmerReg: string
  btnEditFarmerDetails: string
  farmerProfileCardTitle: string
  farmerSubmitting: string
  labelVerificationStatus: string
  farmerVerificationLabels: {
    pending: string
    approved: string
    rejected: string
  }
  farmerPendingBannerTitle: string
  farmerPendingBannerDesc: string
  farmerRejectedBannerTitle: string
  farmerRejectedBannerDesc: string
  farmerApprovedBannerTitle: string
  farmerApprovedBannerDesc: string

  cartTitle: string
  checkoutTitle: string
  cartEmptySubtitle: string
  cartSelectedFromFarms: string
  cartEmptyTitle: string
  cartEmptyDesc: string
  browseMarketplaceBtn: string
  bulkRateTag: string
  dispatchingFrom: string
  etaArrivalPrefix: string
  labelOrderType: string
  optHomeDelivery: string
  optHotelKitchen: string
  optGroceryRetailer: string
  labelRecipientName: string
  labelBusinessContactName: string
  labelDeliveryAddress: string
  labelDeliveryNotes: string
  placeholderDeliveryNotes: string
  checkoutNoticeTitle: string
  checkoutNoticeBody: string
  checkoutSelectAddress: string
  checkoutNewAddressOption: string
  checkoutSaveNewAddressToggle: string
  checkoutAuthRequiredTitle: string
  checkoutAuthRequiredDesc: string
  checkoutAuthRequiredBtn: string
  placingOrderBtn: string
  savedAddressesTitle: string
  addAddressBtn: string
  newAddressTitle: string
  editAddressTitle: string
  labelAddressLabel: string
  placeholderAddressLabel: string
  labelAddressLine: string
  labelArea: string
  labelPincode: string
  setAsDefaultBtn: string
  defaultAddressBadge: string
  noSavedAddressesNotice: string
  saveAddressBtn: string
  harvestTotalLabel: string
  savingsLinePrefix: string
  savingsLineSuffix: string
  reviewCheckoutBtn: string
  confirmOrderBtn: string
  paymentMethodLabel: string
  codMethodTitle: string
  codMethodOnlyDesc: string
  codBadgeShort: string
  paymentStatusLabel: string
  paymentStatuses: {
    pending: string
    paid: string
  }
  placeCodOrderBtn: string
  codCollectOnDeliveryHint: string

  selectLocationTitle: string
  selectLocationSubtitle: string
  pincodePlaceholder: string
  locationCities: Record<string, { area: string; city: string; hubName: string }>

  authLoginTab: string
  authSignupTab: string
  authWelcomeBack: string
  authRegisterFarm: string
  authCreateBuyer: string
  authSubtitleFarmer: string
  authSubtitleBuyer: string
  roleCustomerBusiness: string
  roleFarmerSeller: string
  labelFarmOrFarmerName: string
  placeholderFarmOrBuyerName: { farmer: string; buyer: string }
  labelMobileOrEmail: string
  placeholderMobileOrEmail: string
  labelDistrictState: string
  placeholderDistrictState: string
  btnContinueAccount: string
  btnContinueFarmer: string
  btnCreateFreeAccount: string
  authFootnote: string
  labelPassword: string
  placeholderPassword: string
  forgotPasswordLink: string
  backToLoginLink: string
  authForgotTitle: string
  authForgotSubtitle: string
  btnSendResetLink: string
  authResetSentNotice: string
  authRecoveryTitle: string
  authRecoverySubtitle: string
  labelNewPassword: string
  placeholderNewPassword: string
  labelConfirmPassword: string
  placeholderConfirmPassword: string
  btnUpdatePassword: string
  authSubmitting: string
  authSupabaseFootnote: string
  authSignupEmailVerifyNotice: string
  authSignupSignedInNotice: string
  authSignupFarmerContinueNotice: string
  authContinueToAppBtn: string
  authWaitCooldownBtn: (seconds: number) => string

  contactEyebrow: string
  contactTitle: string
  contactSubtitle: string
  emailSupportLabel: string
  helplineLabel: string
  helplineHours: string
  opsHubLabel: string
  opsHubAddress: string
  sendInquiryHeading: string
  labelInquiryType: string
  inquiryTypes: { value: string; label: string }[]
  labelMessage: string
  placeholderMessage: string
  btnSubmitInquiry: string

  footerAbout: string
  footerNavTitle: string
  footerSupportTitle: string
  footerFarmerTitle: string
  footerHowOrdering: string
  footerBulkSupply: string
  footerFarmerDash: string
  footerFarmerReg: string
  footerRights: string

  validation: {
    requiredNamePhone: string
    requiredField: string
    invalidPhone: string
    invalidInquiryPhone: string
    invalidEmail: string
    invalidPincode: string
    requiredMessage: string
    requiredProductName: string
    requiredProductLocation: string
    invalidProductPrice: string
    invalidProductStock: string
    invalidImageFile: string
    requiredProductImage: string
    requiredEmailPassword: string
    passwordTooShort: string
    passwordMismatch: string
    requiredDistrictState: string
    requiredFarmerFields: string
    invalidLoginCredentials: string
    emailNotConfirmed: string
    userAlreadyRegistered: string
    authRateLimitWithSeconds: (seconds: number) => string
    authRateLimitGeneric: string
    authGenericError: string
  }

  toasts: {
    addedToCart: (kg: number, productName: string) => string
    orderPlaced: (orderId: string) => string
    liveOrderPlaced: (orderNumber: string) => string
    orderCancelled: (orderNumber: string) => string
    addressSaved: string
    addressDeleted: string
    defaultAddressUpdated: string
    reordered: (count: number, orderId: string) => string
    reorderUnavailable: string
    productPublished: (name: string) => string
    productUpdated: (name: string) => string
    productStockUpdated: (name: string, qty: number) => string
    productDeleted: (name: string) => string
    adminFarmerApproved: (farmName: string) => string
    adminFarmerRejected: (farmName: string) => string
    adminBusinessApproved: (businessName: string) => string
    adminBusinessRejected: (businessName: string) => string
    sampleCartClearedOnSignIn: (count: number) => string
    adminInquiryStatusUpdated: (label: string, statusLabel: string) => string
    orderStatusUpdated: (orderId: string, statusLabel: string) => string
    buyerProfileSaved: string
    farmerProfileSaved: string
    farmerRegisteredPending: string
    farmerProfileUpdatedDb: string
    inquirySubmitted: (name: string, inquiryType: string) => string
    bulkRfqSubmitted: (roleLabel: string, businessName: string, volume: string) => string
    locationUpdated: (area: string, eta: number) => string
    languageSwitched: (nativeLabel: string) => string
    authSignedIn: (roleLabel: string) => string
    authRegistered: (roleLabel: string) => string
    authSignedOut: string
    authSignOutError: string
    authSessionSignedIn: (identity: string) => string
    authLoginSuccess: string
    authSignupConfirmEmail: string
    authSignupFarmerNextStep: string
    authSignupSuccess: string
    authResetEmailSent: string
    authPasswordUpdated: string
    socialHandle: (platform: string, handle: string) => string
  }

  notifications: {
    bellAriaLabel: (unreadCount: number) => string
    title: string
    unreadSummary: (countLabel: string) => string
    allCaughtUp: string
    refreshBtn: string
    closeAriaLabel: string
    markAllReadBtn: string
    markingAllRead: string
    markReadBtn: string
    markingRead: string
    statusUnread: string
    statusRead: string
    loadMoreBtn: string
    loadingMore: string
    loadingLabel: string
    emptyTitle: string
    emptyDesc: string
    signInRequiredTitle: string
    signInRequiredDesc: string
    signInBtn: string
    errorTitle: string
    retryBtn: string
    sessionExpiredNotice: string
    markReadToast: string
    markAllReadToast: (count: number) => string
    businessNotifications: {
      roleRestaurant: string
      roleRetailer: string
      adminRequestTitle: (businessName: string) => string
      adminRequestBody: (
        businessName: string,
        ownerName: string,
        roleLabel: string,
      ) => string
      approvedTitle: (businessName: string) => string
      approvedBody: (businessName: string) => string
      rejectedTitle: (businessName: string) => string
      rejectedBodyWithReason: (businessName: string, reason: string) => string
      rejectedBodyNoReason: (businessName: string) => string
    }
  }

  footerLegalTitle: string
  legalDraftBadge: string
  legalDraftNotice: string
  legalPrivacyTitle: string
  legalPrivacySubtitle: string
  legalTermsTitle: string
  legalTermsSubtitle: string
  legalRefundTitle: string
  legalRefundSubtitle: string
  notFoundTitle: string
  notFoundDesc: string
  notFoundBackBtn: string
  pageLoadingLabel: string

  products: Record<string, LocalizedProductContent>
}
