import { useEffect } from 'react'
import { TRANSLATIONS } from '../i18n/translations'
import {
  formatNotificationDisplayContent,
  formatNotificationTimestamp,
  formatUnreadBadgeCount,
} from '../services/notificationUtils'
import type {
  AuthModalMode,
  LanguageCode,
  NotificationRecord,
  UserRole,
} from '../types/marketplace'
import { BellIcon, CheckCircleIcon, CloseIcon } from './Icons'
import './NotificationCentre.css'

interface NotificationCentreProps {
  isOpen: boolean
  isAuthenticated: boolean
  authLoading: boolean
  language: LanguageCode
  notifications: NotificationRecord[]
  unreadCount: number
  hasMore: boolean
  loading: boolean
  loadingMore: boolean
  error: string | null
  sessionExpired: boolean
  markingId: string | null
  markingAll: boolean
  onClose: () => void
  onRefresh: () => void
  onLoadMore: () => void
  onMarkAsRead: (notificationId: string) => void
  onMarkAllAsRead: () => void
  onOpenAuth: (mode: AuthModalMode, role: UserRole) => void
}

export function NotificationCentre({
  isOpen,
  isAuthenticated,
  authLoading,
  language,
  notifications,
  unreadCount,
  hasMore,
  loading,
  loadingMore,
  error,
  sessionExpired,
  markingId,
  markingAll,
  onClose,
  onRefresh,
  onLoadMore,
  onMarkAsRead,
  onMarkAllAsRead,
  onOpenAuth,
}: NotificationCentreProps) {
  const t = TRANSLATIONS[language]
  const nt = t.notifications

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) {
    return null
  }

  const showSignedOutView = !authLoading && !isAuthenticated
  const showLoadingView = (authLoading || loading) && notifications.length === 0
  const showEmptyView =
    !showSignedOutView &&
    !showLoadingView &&
    !error &&
    notifications.length === 0

  return (
    <div
      className="drawer-backdrop notification-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <aside
        className="notification-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-centre-title"
      >
        <div className="notification-drawer__header">
          <div className="notification-drawer__title-group">
            <h2 id="notification-centre-title">{nt.title}</h2>
            {isAuthenticated && (
              <p className="notification-drawer__subtitle">
                {unreadCount > 0
                  ? nt.unreadSummary(formatUnreadBadgeCount(unreadCount))
                  : nt.allCaughtUp}
              </p>
            )}
          </div>

          <div className="notification-drawer__header-actions">
            {isAuthenticated && (
              <button
                type="button"
                className="notification-refresh-btn"
                onClick={onRefresh}
                disabled={loading || loadingMore || markingAll}
              >
                {nt.refreshBtn}
              </button>
            )}
            <button
              type="button"
              className="drawer-close-btn"
              onClick={onClose}
              aria-label={nt.closeAriaLabel}
            >
              <CloseIcon className="drawer-close-btn__icon" />
            </button>
          </div>
        </div>

        {isAuthenticated && notifications.length > 0 && (
          <div className="notification-drawer__toolbar">
            <button
              type="button"
              className="notification-mark-all-btn"
              onClick={onMarkAllAsRead}
              disabled={unreadCount === 0 || markingAll || loading}
            >
              <CheckCircleIcon className="notification-mark-all-btn__icon" />
              <span>{markingAll ? nt.markingAllRead : nt.markAllReadBtn}</span>
            </button>
          </div>
        )}

        <div className="notification-drawer__body">
          {showSignedOutView && (
            <div className="notification-state-card">
              <div className="notification-state-card__icon-wrap">
                <BellIcon className="notification-state-card__icon" />
              </div>
              <h3>{nt.signInRequiredTitle}</h3>
              <p>{nt.signInRequiredDesc}</p>
              <button
                type="button"
                className="notification-primary-btn"
                onClick={() => {
                  onClose()
                  onOpenAuth('login', 'buyer')
                }}
              >
                {nt.signInBtn}
              </button>
            </div>
          )}

          {!showSignedOutView && error && (
            <div className="notification-error-banner" role="alert">
              <div className="notification-error-banner__content">
                <strong>{nt.errorTitle}</strong>
                <p>{sessionExpired ? nt.sessionExpiredNotice : error}</p>
              </div>
              <div className="notification-error-banner__actions">
                {sessionExpired ? (
                  <button
                    type="button"
                    className="notification-primary-btn"
                    onClick={() => {
                      onClose()
                      onOpenAuth('login', 'buyer')
                    }}
                  >
                    {nt.signInBtn}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="notification-secondary-btn"
                    onClick={onRefresh}
                    disabled={loading}
                  >
                    {nt.retryBtn}
                  </button>
                )}
              </div>
            </div>
          )}

          {showLoadingView && (
            <div className="notification-loading-state" aria-busy="true" aria-live="polite">
              <div className="notification-skeleton" />
              <div className="notification-skeleton" />
              <div className="notification-skeleton" />
              <p>{nt.loadingLabel}</p>
            </div>
          )}

          {showEmptyView && (
            <div className="notification-state-card">
              <div className="notification-state-card__icon-wrap">
                <BellIcon className="notification-state-card__icon" />
              </div>
              <h3>{nt.emptyTitle}</h3>
              <p>{nt.emptyDesc}</p>
            </div>
          )}

          {!showSignedOutView && notifications.length > 0 && (
            <>
              <ul className="notification-list">
                {notifications.map((item) => {
                  const isItemBusy = markingId === item.id || markingAll
                  const displayContent = formatNotificationDisplayContent(item, nt)
                  return (
                    <li
                      key={item.id}
                      className={`notification-card ${
                        item.isRead
                          ? 'notification-card--read'
                          : 'notification-card--unread'
                      }`}
                    >
                      <div className="notification-card__top">
                        <span
                          className={`notification-status-pill ${
                            item.isRead
                              ? 'notification-status-pill--read'
                              : 'notification-status-pill--unread'
                          }`}
                        >
                          {!item.isRead && (
                            <span
                              className="notification-status-pill__dot"
                              aria-hidden="true"
                            />
                          )}
                          {item.isRead ? nt.statusRead : nt.statusUnread}
                        </span>
                        <time
                          className="notification-card__time"
                          dateTime={item.createdAt}
                        >
                          {formatNotificationTimestamp(item.createdAt, language)}
                        </time>
                      </div>

                      <h3 className="notification-card__title">{displayContent.title}</h3>
                      <p className="notification-card__body">{displayContent.body}</p>

                      {!item.isRead && (
                        <div className="notification-card__actions">
                          <button
                            type="button"
                            className="notification-item-read-btn"
                            onClick={() => onMarkAsRead(item.id)}
                            disabled={isItemBusy}
                          >
                            {markingId === item.id
                              ? nt.markingRead
                              : nt.markReadBtn}
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>

              {hasMore && (
                <div className="notification-load-more-wrap">
                  <button
                    type="button"
                    className="notification-load-more-btn"
                    onClick={onLoadMore}
                    disabled={loadingMore || loading}
                  >
                    {loadingMore ? nt.loadingMore : nt.loadMoreBtn}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
