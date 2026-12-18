import { useMemo, useState } from 'react'
import { TRANSLATIONS } from '../i18n/translations'
import {
  computeAdminInquiryStats,
  filterAdminBulkInquiries,
  filterAdminContactInquiries,
  VALID_BULK_INQUIRY_STATUSES,
  VALID_CONTACT_INQUIRY_STATUSES,
  type AdminInquiryStatusFilter,
  type AdminInquiryTypeFilter,
} from '../services/adminInquiryUtils'
import {
  computeAdminVerificationStats,
  filterAdminBusinessApplications,
  filterAdminFarmerApplications,
  validateVerificationDecision,
  type AdminStatusFilter,
  type VerificationDecision,
} from '../services/adminVerificationUtils'
import type {
  AdminBusinessApplication,
  AdminFarmerApplication,
  AuthenticatedAccountInfo,
  AuthModalMode,
  BulkInquiryRecord,
  BulkInquiryStatus,
  CategoryId,
  ContactInquiryRecord,
  ContactInquiryStatus,
  LanguageCode,
  UserRole,
} from '../types/marketplace'
import { CheckCircleIcon, CloseIcon, SearchIcon } from './Icons'
import './AdminDashboardView.css'

type AdminWorkspaceTab = 'farmers' | 'businesses' | 'inquiries'

type SelectedInquiryDetail =
  | { kind: 'bulk'; id: string }
  | { kind: 'contact'; id: string }

interface AdminDashboardViewProps {
  applications: AdminFarmerApplication[]
  businessApplications?: AdminBusinessApplication[]
  loading?: boolean
  businessLoading?: boolean
  submitting?: boolean
  businessSubmitting?: boolean
  error?: string | null
  businessError?: string | null
  rejectionNotes?: Record<string, string>
  bulkInquiries?: BulkInquiryRecord[]
  contactInquiries?: ContactInquiryRecord[]
  inquiriesLoading?: boolean
  inquiriesSubmittingId?: string | null
  inquiriesError?: string | null
  authUser: AuthenticatedAccountInfo | null
  authLoading: boolean
  language: LanguageCode
  onRefresh: () => Promise<void> | void
  onRefreshBusinesses?: () => Promise<void> | void
  onRefreshInquiries?: () => Promise<void> | void
  onVerifyFarmer: (
    farmerProfileId: string,
    decision: VerificationDecision,
    rejectionReason?: string,
  ) => Promise<boolean>
  onVerifyBusiness?: (
    profileId: string,
    decision: VerificationDecision,
    rejectionReason?: string,
  ) => Promise<boolean>
  onUpdateBulkInquiryStatus?: (
    inquiryId: string,
    status: BulkInquiryStatus,
  ) => Promise<boolean>
  onUpdateContactInquiryStatus?: (
    inquiryId: string,
    status: ContactInquiryStatus,
  ) => Promise<boolean>
  onOpenAuth: (mode: AuthModalMode, role: UserRole) => void
  onBackToStorefront: () => void
}

export function AdminDashboardView({
  applications,
  businessApplications = [],
  loading = false,
  businessLoading = false,
  submitting = false,
  businessSubmitting = false,
  error = null,
  businessError = null,
  rejectionNotes = {},
  bulkInquiries = [],
  contactInquiries = [],
  inquiriesLoading = false,
  inquiriesSubmittingId = null,
  inquiriesError = null,
  authUser,
  authLoading,
  language,
  onRefresh,
  onRefreshBusinesses,
  onRefreshInquiries,
  onVerifyFarmer,
  onVerifyBusiness,
  onUpdateBulkInquiryStatus,
  onUpdateContactInquiryStatus,
  onOpenAuth,
  onBackToStorefront,
}: AdminDashboardViewProps) {
  const t = TRANSLATIONS[language]
  const [adminTab, setAdminTab] = useState<AdminWorkspaceTab>('farmers')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>('all')
  const [businessSearch, setBusinessSearch] = useState('')
  const [businessStatusFilter, setBusinessStatusFilter] =
    useState<AdminStatusFilter>('all')
  const [inquirySearch, setInquirySearch] = useState('')
  const [inquiryTypeFilter, setInquiryTypeFilter] =
    useState<AdminInquiryTypeFilter>('all')
  const [inquiryStatusFilter, setInquiryStatusFilter] =
    useState<AdminInquiryStatusFilter>('all')
  const [selectedInquiryDetail, setSelectedInquiryDetail] =
    useState<SelectedInquiryDetail | null>(null)
  const [pendingAction, setPendingAction] = useState<
    | {
        kind: 'farmer'
        application: AdminFarmerApplication
        decision: VerificationDecision
      }
    | {
        kind: 'business'
        business: AdminBusinessApplication
        decision: VerificationDecision
      }
    | null
  >(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [modalError, setModalError] = useState<string | null>(null)

  const stats = useMemo(
    () => computeAdminVerificationStats(applications),
    [applications],
  )

  const filteredApplications = useMemo(
    () => filterAdminFarmerApplications(applications, searchQuery, statusFilter),
    [applications, searchQuery, statusFilter],
  )

  const businessStats = useMemo(() => {
    let pending = 0
    let approved = 0
    let rejected = 0
    for (const biz of businessApplications) {
      if (biz.businessVerificationStatus === 'approved') approved += 1
      else if (biz.businessVerificationStatus === 'rejected') rejected += 1
      else pending += 1
    }
    return {
      total: businessApplications.length,
      pending,
      approved,
      rejected,
    }
  }, [businessApplications])

  const filteredBusinesses = useMemo(
    () =>
      filterAdminBusinessApplications(
        businessApplications,
        businessSearch,
        businessStatusFilter,
      ),
    [businessApplications, businessSearch, businessStatusFilter],
  )

  const inquiryStats = useMemo(
    () => computeAdminInquiryStats(bulkInquiries, contactInquiries),
    [bulkInquiries, contactInquiries],
  )

  const filteredBulkInquiries = useMemo(() => {
    if (inquiryTypeFilter === 'contact') return []
    return filterAdminBulkInquiries(
      bulkInquiries,
      inquirySearch,
      inquiryStatusFilter,
    )
  }, [bulkInquiries, inquirySearch, inquiryStatusFilter, inquiryTypeFilter])

  const filteredContactInquiries = useMemo(() => {
    if (inquiryTypeFilter === 'bulk') return []
    return filterAdminContactInquiries(
      contactInquiries,
      inquirySearch,
      inquiryStatusFilter,
    )
  }, [contactInquiries, inquirySearch, inquiryStatusFilter, inquiryTypeFilter])

  const displayedInquiries = useMemo(() => {
    const combined: Array<
      | { kind: 'bulk'; createdAt: string; record: BulkInquiryRecord }
      | { kind: 'contact'; createdAt: string; record: ContactInquiryRecord }
    > = [
      ...filteredBulkInquiries.map((record) => ({
        kind: 'bulk' as const,
        createdAt: record.createdAt,
        record,
      })),
      ...filteredContactInquiries.map((record) => ({
        kind: 'contact' as const,
        createdAt: record.createdAt,
        record,
      })),
    ]
    return combined.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
  }, [filteredBulkInquiries, filteredContactInquiries])

  const activeInquiryDetail = useMemo(() => {
    if (!selectedInquiryDetail) return null
    if (selectedInquiryDetail.kind === 'bulk') {
      const record = bulkInquiries.find(
        (item) => item.id === selectedInquiryDetail.id,
      )
      return record ? { kind: 'bulk' as const, record } : null
    }
    const record = contactInquiries.find(
      (item) => item.id === selectedInquiryDetail.id,
    )
    return record ? { kind: 'contact' as const, record } : null
  }, [selectedInquiryDetail, bulkInquiries, contactInquiries])

  const getCategoryLabel = (categoryId: CategoryId): string => {
    if (categoryId === 'vegetables') return t.freshVegetables
    if (categoryId === 'fruits') return t.freshFruits
    return t.grainsAndCrops
  }

  const formatDateTime = (isoDate: string): string => {
    if (!isoDate) return '—'
    const parsed = new Date(isoDate)
    if (Number.isNaN(parsed.getTime())) return isoDate
    return parsed.toLocaleString()
  }

  const isAuthorizedAdmin = Boolean(authUser?.isAdmin)

  if (authLoading) {
    return (
      <section className="admin-dash" id="admin-dashboard">
        <div className="container">
          <div className="admin-empty-card">
            <p>{t.checkingSessionLabel}</p>
          </div>
        </div>
      </section>
    )
  }

  if (!authUser || !isAuthorizedAdmin) {
    return (
      <section className="admin-dash" id="admin-dashboard">
        <div className="container">
          <div className="admin-access-card" role="alert">
            <span className="section-kicker">{t.adminEyebrow}</span>
            <h1>{t.adminAccessDeniedTitle}</h1>
            <p>{t.adminAccessDeniedDesc}</p>
            <div className="admin-access-card__actions">
              {!authUser && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onOpenAuth('login', 'buyer')}
                >
                  {t.adminSignInRequiredBtn}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onBackToStorefront}
              >
                {t.navStore}
              </button>
            </div>
          </div>
        </div>
      </section>
    )
  }

  const openConfirmation = (
    application: AdminFarmerApplication,
    decision: VerificationDecision,
  ) => {
    setPendingAction({ kind: 'farmer', application, decision })
    setRejectionReason('')
    setModalError(null)
  }

  const openBusinessConfirmation = (
    business: AdminBusinessApplication,
    decision: VerificationDecision,
  ) => {
    setPendingAction({ kind: 'business', business, decision })
    setRejectionReason('')
    setModalError(null)
  }

  const isAnyDecisionSubmitting = submitting || businessSubmitting

  const closeConfirmation = () => {
    if (isAnyDecisionSubmitting) return
    setPendingAction(null)
    setRejectionReason('')
    setModalError(null)
  }

  const handleConfirmDecision = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!pendingAction) return

    const issue = validateVerificationDecision(
      pendingAction.decision,
      rejectionReason,
    )
    if (issue === 'missing-reason') {
      setModalError(t.adminRejectionReasonRequired)
      return
    }

    setModalError(null)
    const trimmedReason =
      pendingAction.decision === 'rejected' ? rejectionReason.trim() : undefined

    const ok =
      pendingAction.kind === 'farmer'
        ? await onVerifyFarmer(
            pendingAction.application.id,
            pendingAction.decision,
            trimmedReason,
          )
        : await onVerifyBusiness?.(
            pendingAction.business.id,
            pendingAction.decision,
            trimmedReason,
          )
    if (ok) {
      setPendingAction(null)
      setRejectionReason('')
    }
  }

  const statusTabs: { id: AdminStatusFilter; label: string; count: number }[] = [
    { id: 'all', label: t.adminFilterAll, count: stats.totalFarmers },
    {
      id: 'pending',
      label: t.farmerVerificationLabels.pending,
      count: stats.pendingFarmers,
    },
    {
      id: 'approved',
      label: t.farmerVerificationLabels.approved,
      count: stats.approvedFarmers,
    },
    {
      id: 'rejected',
      label: t.farmerVerificationLabels.rejected,
      count: stats.rejectedFarmers,
    },
  ]

  return (
    <section className="admin-dash" id="admin-dashboard">
      <div className="container">
        <div className="admin-dash__header">
          <div>
            <span className="section-kicker">{t.adminEyebrow}</span>
            <h1>{t.adminTitle}</h1>
            <p>
              {adminTab === 'farmers'
                ? t.adminSubtitle
                : adminTab === 'businesses'
                  ? t.adminBusinessSubtitle
                  : t.adminInquiriesSubtitle}
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={
              adminTab === 'farmers'
                ? loading || submitting
                : adminTab === 'businesses'
                  ? businessLoading || businessSubmitting
                  : inquiriesLoading || Boolean(inquiriesSubmittingId)
            }
            onClick={() => {
              if (adminTab === 'farmers') {
                void onRefresh()
              } else if (adminTab === 'businesses') {
                void onRefreshBusinesses?.()
              } else {
                void onRefreshInquiries?.()
              }
            }}
          >
            {(adminTab === 'farmers'
              ? loading
              : adminTab === 'businesses'
                ? businessLoading
                : inquiriesLoading)
              ? t.authSubmitting
              : t.adminRefreshBtn}
          </button>
        </div>

        <div className="admin-workspace-tabs" role="tablist" aria-label={t.adminTitle}>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'farmers'}
            className={`admin-workspace-tab ${
              adminTab === 'farmers' ? 'admin-workspace-tab--active' : ''
            }`}
            onClick={() => setAdminTab('farmers')}
          >
            {t.adminTabFarmers} ({stats.totalFarmers})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'businesses'}
            className={`admin-workspace-tab ${
              adminTab === 'businesses' ? 'admin-workspace-tab--active' : ''
            }`}
            onClick={() => setAdminTab('businesses')}
          >
            {t.adminTabBusinesses} ({businessStats.total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'inquiries'}
            className={`admin-workspace-tab ${
              adminTab === 'inquiries' ? 'admin-workspace-tab--active' : ''
            }`}
            onClick={() => setAdminTab('inquiries')}
          >
            {t.adminTabInquiries} ({inquiryStats.totalInquiries})
          </button>
        </div>

        {adminTab === 'farmers' ? (
          <>
            <div className="admin-kpis">
              <div className="admin-kpi-card">
                <span>{t.adminStatTotal}</span>
                <strong>{stats.totalFarmers}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--pending">
                <span>{t.adminStatPending}</span>
                <strong>{stats.pendingFarmers}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--approved">
                <span>{t.adminStatApproved}</span>
                <strong>{stats.approvedFarmers}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--rejected">
                <span>{t.adminStatRejected}</span>
                <strong>{stats.rejectedFarmers}</strong>
              </div>
            </div>

            <div className="admin-toolbar">
              <div className="admin-search-box">
                <SearchIcon className="admin-search-box__icon" />
                <input
                  type="search"
                  placeholder={t.adminSearchPlaceholder}
                  aria-label={t.adminSearchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="admin-filter-tabs" role="tablist">
                {statusTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === tab.id}
                    className={`qcom-tab ${statusFilter === tab.id ? 'qcom-tab--active' : ''}`}
                    onClick={() => setStatusFilter(tab.id)}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="admin-error-panel" role="alert">
                <p className="form-error-msg">{error}</p>
                <small>{t.adminServerSetupNotice}</small>
              </div>
            )}

            {loading ? (
              <div className="admin-empty-card">
                <p>{t.adminLoadingApplications}</p>
              </div>
            ) : filteredApplications.length === 0 ? (
              <div className="admin-empty-card">
                <h3>{t.adminEmptyTitle}</h3>
                <p>{t.adminEmptyDesc}</p>
              </div>
            ) : (
              <div className="admin-applications-grid">
                {filteredApplications.map((app) => {
                  const fullLocation = [app.village, app.district, app.state]
                    .filter(Boolean)
                    .join(', ')
                  const appliedDate = app.createdAt
                    ? new Date(app.createdAt).toLocaleDateString()
                    : ''
                  const persistedRejectionReason =
                    app.rejectionReason ?? rejectionNotes[app.id]

                  return (
                    <article key={app.id} className="admin-app-card">
                      <div className="admin-app-card__head">
                        <div>
                          <h2>{app.farmName}</h2>
                          <p className="admin-app-card__farmer">{app.farmerName}</p>
                        </div>
                        <span
                          className={`verification-badge verification-badge--${app.verificationStatus}`}
                        >
                          {t.farmerVerificationLabels[app.verificationStatus]}
                        </span>
                      </div>

                      <dl className="admin-app-card__details">
                        <div>
                          <dt>{t.adminPhoneLabel}</dt>
                          <dd>{app.phone}</dd>
                        </div>
                        <div>
                          <dt>{t.adminLocationLabel}</dt>
                          <dd>{fullLocation}</dd>
                        </div>
                        {app.primaryCrops && (
                          <div>
                            <dt>{t.adminCropsLabel}</dt>
                            <dd>{app.primaryCrops}</dd>
                          </div>
                        )}
                        {app.fpoMemberId && (
                          <div>
                            <dt>{t.adminFpoLabel}</dt>
                            <dd>{app.fpoMemberId}</dd>
                          </div>
                        )}
                        {appliedDate && (
                          <div>
                            <dt>{t.adminAppliedOnLabel}</dt>
                            <dd>{appliedDate}</dd>
                          </div>
                        )}
                      </dl>

                      {persistedRejectionReason && app.verificationStatus === 'rejected' && (
                        <p className="admin-app-card__reason">
                          <strong>{t.adminRejectionReasonLabel}:</strong>{' '}
                          {persistedRejectionReason}
                        </p>
                      )}

                      {app.verificationStatus === 'pending' && (
                        <div className="admin-app-card__actions">
                          <button
                            type="button"
                            className="btn btn-primary farmer-btn-sm"
                            disabled={submitting}
                            onClick={() => openConfirmation(app, 'approved')}
                          >
                            <CheckCircleIcon className="admin-action-icon" />
                            {t.adminApproveBtn}
                          </button>
                          <button
                            type="button"
                            className="btn btn-accent farmer-btn-sm"
                            disabled={submitting}
                            onClick={() => openConfirmation(app, 'rejected')}
                          >
                            {t.adminRejectBtn}
                          </button>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </>
        ) : adminTab === 'businesses' ? (
          <>
            <div className="admin-kpis">
              <div className="admin-kpi-card">
                <span>{t.adminTabBusinesses}</span>
                <strong>{businessStats.total}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--pending">
                <span>{t.adminStatPending}</span>
                <strong>{businessStats.pending}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--approved">
                <span>{t.businessVerificationLabels.approved}</span>
                <strong>{businessStats.approved}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--rejected">
                <span>{t.adminStatRejected}</span>
                <strong>{businessStats.rejected}</strong>
              </div>
            </div>

            <div className="admin-toolbar">
              <div className="admin-search-box">
                <SearchIcon className="admin-search-box__icon" />
                <input
                  type="search"
                  placeholder={t.adminInquiriesSearchPlaceholder}
                  aria-label={t.adminInquiriesSearchPlaceholder}
                  value={businessSearch}
                  onChange={(e) => setBusinessSearch(e.target.value)}
                />
              </div>

              <div className="admin-filter-tabs" role="tablist">
                {(
                  [
                    { id: 'all', label: t.adminFilterAll, count: businessStats.total },
                    {
                      id: 'pending',
                      label: t.businessVerificationLabels.pending,
                      count: businessStats.pending,
                    },
                    {
                      id: 'approved',
                      label: t.businessVerificationLabels.approved,
                      count: businessStats.approved,
                    },
                    {
                      id: 'rejected',
                      label: t.businessVerificationLabels.rejected,
                      count: businessStats.rejected,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={businessStatusFilter === tab.id}
                    className={`qcom-tab ${
                      businessStatusFilter === tab.id ? 'qcom-tab--active' : ''
                    }`}
                    onClick={() => setBusinessStatusFilter(tab.id)}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>
            </div>

            {businessError && (
              <div className="admin-error-panel" role="alert">
                <p className="form-error-msg">{businessError}</p>
                <small>{t.adminServerSetupNotice}</small>
              </div>
            )}

            {businessLoading ? (
              <div className="admin-empty-card">
                <p>{t.adminLoadingApplications}</p>
              </div>
            ) : filteredBusinesses.length === 0 ? (
              <div className="admin-empty-card">
                <h3>{t.adminBusinessEmptyTitle}</h3>
                <p>{t.adminBusinessEmptyDesc}</p>
              </div>
            ) : (
              <div className="admin-applications-grid">
                {filteredBusinesses.map((biz) => (
                  <article key={biz.id} className="admin-app-card">
                    <div className="admin-app-card__head">
                      <div>
                        <h2>{biz.businessName}</h2>
                        <p className="admin-app-card__farmer">
                          {biz.fullName} • {t.roleLabels[biz.role]}
                        </p>
                      </div>
                      <span
                        className={`verification-badge verification-badge--${biz.businessVerificationStatus}`}
                      >
                        {t.businessVerificationLabels[biz.businessVerificationStatus]}
                      </span>
                    </div>

                    <dl className="admin-app-card__details">
                      {biz.email && (
                        <div>
                          <dt>{t.labelEmail}</dt>
                          <dd>{biz.email}</dd>
                        </div>
                      )}
                      {biz.phone && (
                        <div>
                          <dt>{t.adminPhoneLabel}</dt>
                          <dd>{biz.phone}</dd>
                        </div>
                      )}
                      {biz.city && (
                        <div>
                          <dt>{t.labelCity}</dt>
                          <dd>{biz.city}</dd>
                        </div>
                      )}
                      {biz.createdAt && (
                        <div>
                          <dt>{t.adminAppliedOnLabel}</dt>
                          <dd>{new Date(biz.createdAt).toLocaleDateString()}</dd>
                        </div>
                      )}
                    </dl>

                    {biz.rejectionReason &&
                      biz.businessVerificationStatus === 'rejected' && (
                        <p className="admin-app-card__reason">
                          <strong>{t.adminRejectionReasonLabel}:</strong>{' '}
                          {biz.rejectionReason}
                        </p>
                      )}

                    {biz.businessVerificationStatus === 'pending' && (
                      <div className="admin-app-card__actions">
                        <button
                          type="button"
                          className="btn btn-primary farmer-btn-sm"
                          disabled={businessSubmitting}
                          onClick={() => openBusinessConfirmation(biz, 'approved')}
                        >
                          <CheckCircleIcon className="admin-action-icon" />
                          {t.adminBusinessApproveBtn}
                        </button>
                        <button
                          type="button"
                          className="btn btn-accent farmer-btn-sm"
                          disabled={businessSubmitting}
                          onClick={() => openBusinessConfirmation(biz, 'rejected')}
                        >
                          {t.adminBusinessRejectBtn}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="admin-kpis">
              <div className="admin-kpi-card">
                <span>{t.adminInquiriesStatTotal}</span>
                <strong>{inquiryStats.totalInquiries}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--pending">
                <span>{t.adminInquiriesStatPending}</span>
                <strong>{inquiryStats.openOrNewCount}</strong>
              </div>
              <div className="admin-kpi-card admin-kpi-card--approved">
                <span>{t.adminInquiriesTypeBulk}</span>
                <strong>{inquiryStats.bulkCount}</strong>
              </div>
              <div className="admin-kpi-card">
                <span>{t.adminInquiriesTypeContact}</span>
                <strong>{inquiryStats.contactCount}</strong>
              </div>
            </div>

            <div className="admin-toolbar">
              <div className="admin-search-box">
                <SearchIcon className="admin-search-box__icon" />
                <input
                  type="search"
                  placeholder={t.adminInquiriesSearchPlaceholder}
                  aria-label={t.adminInquiriesSearchPlaceholder}
                  value={inquirySearch}
                  onChange={(e) => setInquirySearch(e.target.value)}
                />
              </div>

              <div className="admin-inquiries-filters">
                <div className="admin-filter-tabs" role="tablist">
                  {(
                    [
                      {
                        id: 'all',
                        label: t.adminInquiriesTypeAll,
                        count: inquiryStats.totalInquiries,
                      },
                      {
                        id: 'bulk',
                        label: t.adminInquiriesTypeBulk,
                        count: inquiryStats.bulkCount,
                      },
                      {
                        id: 'contact',
                        label: t.adminInquiriesTypeContact,
                        count: inquiryStats.contactCount,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={inquiryTypeFilter === tab.id}
                      className={`qcom-tab ${
                        inquiryTypeFilter === tab.id ? 'qcom-tab--active' : ''
                      }`}
                      onClick={() => {
                        setInquiryTypeFilter(tab.id)
                        setInquiryStatusFilter('all')
                      }}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  ))}
                </div>

                <select
                  className="admin-status-select"
                  aria-label={t.labelInquiryStatus}
                  value={inquiryStatusFilter}
                  onChange={(e) =>
                    setInquiryStatusFilter(
                      e.target.value as AdminInquiryStatusFilter,
                    )
                  }
                >
                  <option value="all">{t.filterAll}</option>
                  {inquiryTypeFilter !== 'contact' &&
                    VALID_BULK_INQUIRY_STATUSES.map((st) => (
                      <option key={`bulk-${st}`} value={st}>
                        {t.adminInquiriesTypeBulk}: {t.bulkInquiryStatuses[st]}
                      </option>
                    ))}
                  {inquiryTypeFilter !== 'bulk' &&
                    VALID_CONTACT_INQUIRY_STATUSES.map((st) => (
                      <option key={`contact-${st}`} value={st}>
                        {t.adminInquiriesTypeContact}:{' '}
                        {t.contactInquiryStatuses[st]}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {inquiriesError && (
              <div className="admin-error-panel" role="alert">
                <p className="form-error-msg">{inquiriesError}</p>
                <small>{t.adminInquiriesServerSetupNotice}</small>
              </div>
            )}

            {inquiriesLoading ? (
              <div className="admin-empty-card">
                <p>{t.adminInquiriesLoading}</p>
              </div>
            ) : displayedInquiries.length === 0 ? (
              <div className="admin-empty-card">
                <h3>{t.adminInquiriesEmptyTitle}</h3>
                <p>{t.adminInquiriesEmptyDesc}</p>
              </div>
            ) : (
              <div className="admin-applications-grid">
                {displayedInquiries.map((entry) => {
                  if (entry.kind === 'bulk') {
                    const item = entry.record
                    const isBusy = inquiriesSubmittingId === item.id
                    return (
                      <article
                        key={`bulk-${item.id}`}
                        className="admin-app-card"
                      >
                        <div className="admin-app-card__head">
                          <div>
                            <span className="admin-inquiry-kind-pill admin-inquiry-kind-pill--bulk">
                              {t.adminInquiriesTypeBulk}
                            </span>
                            <h2>{item.businessName}</h2>
                            <p className="admin-app-card__farmer">
                              {t.segments[item.buyerSegment]}
                            </p>
                          </div>
                          <span
                            className={`admin-inquiry-status-badge admin-inquiry-status-badge--${item.status}`}
                          >
                            {t.bulkInquiryStatuses[item.status]}
                          </span>
                        </div>

                        <dl className="admin-app-card__details">
                          <div>
                            <dt>{t.labelContactName}</dt>
                            <dd>{item.contactName || '—'}</dd>
                          </div>
                          <div>
                            <dt>{t.labelContactPhone}</dt>
                            <dd>{item.contactPhone}</dd>
                          </div>
                          <div>
                            <dt>{t.labelCity}</dt>
                            <dd>{item.city || '—'}</dd>
                          </div>
                          <div>
                            <dt>{t.labelDailyVolume}</dt>
                            <dd>{item.dailyVolume}</dd>
                          </div>
                          <div>
                            <dt>{t.adminSubmittedOnLabel}</dt>
                            <dd>
                              {new Date(item.createdAt).toLocaleDateString()}
                            </dd>
                          </div>
                          <div>
                            <dt>{t.labelPreferredCategories}</dt>
                            <dd>
                              {item.preferredCategories
                                .map(getCategoryLabel)
                                .join(', ') || '—'}
                            </dd>
                          </div>
                        </dl>

                        {item.notes && (
                          <p className="admin-inquiry-note">{item.notes}</p>
                        )}

                        <div className="admin-inquiry-card__footer">
                          <label className="admin-inquiry-status-control">
                            <span>{t.adminUpdateStatusLabel}</span>
                            <select
                              value={item.status}
                              disabled={isBusy}
                              onChange={(e) =>
                                void onUpdateBulkInquiryStatus?.(
                                  item.id,
                                  e.target.value as BulkInquiryStatus,
                                )
                              }
                            >
                              {VALID_BULK_INQUIRY_STATUSES.map((statusOption) => (
                                <option key={statusOption} value={statusOption}>
                                  {t.bulkInquiryStatuses[statusOption]}
                                </option>
                              ))}
                            </select>
                          </label>

                          <button
                            type="button"
                            className="btn btn-secondary farmer-btn-sm"
                            onClick={() =>
                              setSelectedInquiryDetail({
                                kind: 'bulk',
                                id: item.id,
                              })
                            }
                          >
                            {t.adminViewDetailsBtn}
                          </button>
                        </div>
                      </article>
                    )
                  }

                  const item = entry.record
                  const isBusy = inquiriesSubmittingId === item.id
                  return (
                    <article
                      key={`contact-${item.id}`}
                      className="admin-app-card"
                    >
                      <div className="admin-app-card__head">
                        <div>
                          <span className="admin-inquiry-kind-pill admin-inquiry-kind-pill--contact">
                            {t.adminInquiriesTypeContact}
                          </span>
                          <h2>{item.fullName}</h2>
                          <p className="admin-app-card__farmer">
                            {item.inquiryType}
                          </p>
                        </div>
                        <span
                          className={`admin-inquiry-status-badge admin-inquiry-status-badge--${item.status}`}
                        >
                          {t.contactInquiryStatuses[item.status]}
                        </span>
                      </div>

                      <dl className="admin-app-card__details">
                        <div>
                          <dt>{t.labelEmail}</dt>
                          <dd>{item.email}</dd>
                        </div>
                        <div>
                          <dt>{t.adminSubmittedOnLabel}</dt>
                          <dd>{new Date(item.createdAt).toLocaleDateString()}</dd>
                        </div>
                      </dl>

                      <p className="admin-inquiry-note">{item.message}</p>

                      <div className="admin-inquiry-card__footer">
                        <label className="admin-inquiry-status-control">
                          <span>{t.adminUpdateStatusLabel}</span>
                          <select
                            value={item.status}
                            disabled={isBusy}
                            onChange={(e) =>
                              void onUpdateContactInquiryStatus?.(
                                item.id,
                                e.target.value as ContactInquiryStatus,
                              )
                            }
                          >
                            {VALID_CONTACT_INQUIRY_STATUSES.map(
                              (statusOption) => (
                                <option key={statusOption} value={statusOption}>
                                  {t.contactInquiryStatuses[statusOption]}
                                </option>
                              ),
                            )}
                          </select>
                        </label>

                        <button
                          type="button"
                          className="btn btn-secondary farmer-btn-sm"
                          onClick={() =>
                            setSelectedInquiryDetail({
                              kind: 'contact',
                              id: item.id,
                            })
                          }
                        >
                          {t.adminViewDetailsBtn}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {activeInquiryDetail && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setSelectedInquiryDetail(null)}
        >
          <div
            className="admin-confirm-modal admin-inquiry-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t.adminViewDetailsBtn}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="drawer-close-btn admin-confirm-modal__close"
              onClick={() => setSelectedInquiryDetail(null)}
              aria-label={t.close}
            >
              <CloseIcon className="drawer-close-btn__icon" />
            </button>

            {activeInquiryDetail.kind === 'bulk' ? (
              <>
                <span className="admin-inquiry-kind-pill admin-inquiry-kind-pill--bulk">
                  {t.adminInquiriesTypeBulk}
                </span>
                <h2>{activeInquiryDetail.record.businessName}</h2>
                <p className="admin-confirm-modal__desc">
                  {t.segments[activeInquiryDetail.record.buyerSegment]}
                </p>

                <dl className="admin-app-card__details">
                  <div>
                    <dt>{t.labelContactName}</dt>
                    <dd>{activeInquiryDetail.record.contactName || '—'}</dd>
                  </div>
                  <div>
                    <dt>{t.labelContactPhone}</dt>
                    <dd>{activeInquiryDetail.record.contactPhone}</dd>
                  </div>
                  <div>
                    <dt>{t.labelCity}</dt>
                    <dd>{activeInquiryDetail.record.city || '—'}</dd>
                  </div>
                  <div>
                    <dt>{t.labelDailyVolume}</dt>
                    <dd>{activeInquiryDetail.record.dailyVolume}</dd>
                  </div>
                  <div>
                    <dt>{t.labelPreferredCategories}</dt>
                    <dd>
                      {activeInquiryDetail.record.preferredCategories
                        .map(getCategoryLabel)
                        .join(', ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>{t.adminSubmittedOnLabel}</dt>
                    <dd>
                      {formatDateTime(activeInquiryDetail.record.createdAt)}
                    </dd>
                  </div>
                </dl>

                {activeInquiryDetail.record.notes && (
                  <div className="admin-inquiry-modal-message">
                    <strong>{t.labelBulkNotes}</strong>
                    <p>{activeInquiryDetail.record.notes}</p>
                  </div>
                )}

                <div className="admin-inquiry-modal-footer">
                  <label className="admin-inquiry-status-control">
                    <span>{t.adminUpdateStatusLabel}</span>
                    <select
                      value={activeInquiryDetail.record.status}
                      disabled={
                        inquiriesSubmittingId === activeInquiryDetail.record.id
                      }
                      onChange={(e) =>
                        void onUpdateBulkInquiryStatus?.(
                          activeInquiryDetail.record.id,
                          e.target.value as BulkInquiryStatus,
                        )
                      }
                    >
                      {VALID_BULK_INQUIRY_STATUSES.map((statusOption) => (
                        <option key={statusOption} value={statusOption}>
                          {t.bulkInquiryStatuses[statusOption]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setSelectedInquiryDetail(null)}
                  >
                    {t.close}
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="admin-inquiry-kind-pill admin-inquiry-kind-pill--contact">
                  {t.adminInquiriesTypeContact}
                </span>
                <h2>{activeInquiryDetail.record.fullName}</h2>
                <p className="admin-confirm-modal__desc">
                  {activeInquiryDetail.record.inquiryType}
                </p>

                <dl className="admin-app-card__details">
                  <div>
                    <dt>{t.labelEmail}</dt>
                    <dd>{activeInquiryDetail.record.email}</dd>
                  </div>
                  <div>
                    <dt>{t.labelInquiryType}</dt>
                    <dd>{activeInquiryDetail.record.inquiryType}</dd>
                  </div>
                  <div>
                    <dt>{t.adminSubmittedOnLabel}</dt>
                    <dd>
                      {formatDateTime(activeInquiryDetail.record.createdAt)}
                    </dd>
                  </div>
                </dl>

                <div className="admin-inquiry-modal-message">
                  <strong>{t.labelMessage}</strong>
                  <p>{activeInquiryDetail.record.message}</p>
                </div>

                <div className="admin-inquiry-modal-footer">
                  <label className="admin-inquiry-status-control">
                    <span>{t.adminUpdateStatusLabel}</span>
                    <select
                      value={activeInquiryDetail.record.status}
                      disabled={
                        inquiriesSubmittingId === activeInquiryDetail.record.id
                      }
                      onChange={(e) =>
                        void onUpdateContactInquiryStatus?.(
                          activeInquiryDetail.record.id,
                          e.target.value as ContactInquiryStatus,
                        )
                      }
                    >
                      {VALID_CONTACT_INQUIRY_STATUSES.map((statusOption) => (
                        <option key={statusOption} value={statusOption}>
                          {t.contactInquiryStatuses[statusOption]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setSelectedInquiryDetail(null)}
                  >
                    {t.close}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {pendingAction && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={closeConfirmation}
        >
          <div
            className="admin-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-label={
              pendingAction.kind === 'farmer'
                ? pendingAction.decision === 'approved'
                  ? t.adminConfirmApproveTitle
                  : t.adminConfirmRejectTitle
                : pendingAction.decision === 'approved'
                  ? t.adminConfirmBusinessApproveTitle
                  : t.adminConfirmBusinessRejectTitle
            }
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="drawer-close-btn admin-confirm-modal__close"
              onClick={closeConfirmation}
              disabled={isAnyDecisionSubmitting}
              aria-label={t.close}
            >
              <CloseIcon className="drawer-close-btn__icon" />
            </button>

            <h2>
              {pendingAction.kind === 'farmer'
                ? pendingAction.decision === 'approved'
                  ? t.adminConfirmApproveTitle
                  : t.adminConfirmRejectTitle
                : pendingAction.decision === 'approved'
                  ? t.adminConfirmBusinessApproveTitle
                  : t.adminConfirmBusinessRejectTitle}
            </h2>
            <p className="admin-confirm-modal__desc">
              {pendingAction.kind === 'farmer'
                ? pendingAction.decision === 'approved'
                  ? t.adminConfirmApproveDesc(
                      pendingAction.application.farmName,
                      pendingAction.application.farmerName,
                    )
                  : t.adminConfirmRejectDesc(
                      pendingAction.application.farmName,
                      pendingAction.application.farmerName,
                    )
                : pendingAction.decision === 'approved'
                  ? t.adminConfirmBusinessApproveDesc(
                      pendingAction.business.businessName,
                      pendingAction.business.fullName,
                    )
                  : t.adminConfirmBusinessRejectDesc(
                      pendingAction.business.businessName,
                      pendingAction.business.fullName,
                    )}
            </p>

            <form onSubmit={(e) => void handleConfirmDecision(e)} noValidate>
              {pendingAction.decision === 'rejected' && (
                <label className="form-field admin-confirm-modal__reason">
                  <span>{t.adminRejectionReasonLabel} *</span>
                  <textarea
                    rows={3}
                    required
                    disabled={isAnyDecisionSubmitting}
                    placeholder={t.adminRejectionReasonPlaceholder}
                    value={rejectionReason}
                    onChange={(e) => {
                      setRejectionReason(e.target.value)
                      setModalError(null)
                    }}
                  />
                </label>
              )}

              {modalError && (
                <p className="form-error-msg admin-confirm-modal__error" role="alert">
                  {modalError}
                </p>
              )}

              <div className="admin-confirm-modal__actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isAnyDecisionSubmitting}
                  onClick={closeConfirmation}
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className={`btn ${
                    pendingAction.decision === 'approved'
                      ? 'btn-primary'
                      : 'btn-accent'
                  }`}
                  disabled={isAnyDecisionSubmitting}
                >
                  {isAnyDecisionSubmitting
                    ? t.authSubmitting
                    : t.adminConfirmActionBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
