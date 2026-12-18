import type { ActiveTab, AppView } from '../types/marketplace.ts'

export const VIEW_PATHS: Record<Exclude<AppView, 'not-found'>, string> = {
  storefront: '/',
  bulk: '/bulk',
  orders: '/orders',
  farmer: '/farmer',
  profile: '/profile',
  admin: '/admin',
  privacy: '/privacy-policy',
  terms: '/terms-of-service',
  refund: '/cancellation-refund-policy',
}

const PATH_TO_VIEW: Record<string, AppView> = {
  '/': 'storefront',
  '/index.html': 'storefront',
  '/bulk': 'bulk',
  '/orders': 'orders',
  '/farmer': 'farmer',
  '/profile': 'profile',
  '/admin': 'admin',
  '/privacy-policy': 'privacy',
  '/terms-of-service': 'terms',
  '/cancellation-refund-policy': 'refund',
}

export function normalizePathname(pathname: string): string {
  const trimmed = (pathname || '/').trim()
  if (!trimmed || trimmed === '/') return '/'
  const withoutTrailing = trimmed.replace(/\/+$/, '')
  return (withoutTrailing || '/').toLowerCase()
}

export function parseAppViewFromPathname(pathname: string): AppView {
  const normalized = normalizePathname(pathname)
  return PATH_TO_VIEW[normalized] ?? 'not-found'
}

export function getPathForAppView(view: AppView): string {
  if (view === 'not-found') return '/'
  return VIEW_PATHS[view] ?? '/'
}

export function getActiveTabForAppView(view: AppView): ActiveTab {
  if (view === 'bulk') return 'bulk'
  if (view === 'orders') return 'orders'
  if (view === 'farmer') return 'farmer'
  return 'home'
}

export function canNavigateToView(
  view: AppView,
  options: { authLoading: boolean; isAdmin: boolean },
): boolean {
  if (view === 'admin' && !options.authLoading && !options.isAdmin) {
    return false
  }
  return true
}
