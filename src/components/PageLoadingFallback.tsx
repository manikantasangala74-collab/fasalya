interface PageLoadingFallbackProps {
  label: string
}

/**
 * Reusable accessible Suspense fallback displayed while lazy-loaded route
 * chunks are fetched.
 */
export function PageLoadingFallback({ label }: PageLoadingFallbackProps) {
  return (
    <section
      className="view-fallback container section-padding"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="view-fallback__card view-fallback__card--loading">
        <span className="page-loading-spinner" aria-hidden="true" />
        <p className="page-loading-label">{label}</p>
      </div>
    </section>
  )
}
