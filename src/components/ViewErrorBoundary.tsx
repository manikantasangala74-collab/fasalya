import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ViewErrorBoundaryProps {
  children: ReactNode
  variant?: 'inline' | 'overlay'
  title?: string
  description?: string
  retryLabel?: string
  backLabel?: string
  onBack?: () => void
}

interface ViewErrorBoundaryState {
  hasError: boolean
  errorMessage: string | null
}

/**
 * Surfaces runtime and lazy-chunk loading errors clearly instead of hiding
 * failures behind blank Suspense screens.
 */
export class ViewErrorBoundary extends Component<
  ViewErrorBoundaryProps,
  ViewErrorBoundaryState
> {
  state: ViewErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  }

  static getDerivedStateFromError(error: Error): ViewErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected rendering error.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('View render error:', error, info)
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: null })
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    const wrapperClass =
      this.props.variant === 'overlay'
        ? 'view-fallback view-fallback--overlay'
        : 'view-fallback container section-padding'

    return (
      <section className={wrapperClass} role="alertdialog" aria-modal={this.props.variant === 'overlay' ? true : undefined}>
        <div className="view-fallback__card view-fallback__card--error">
          <h2>{this.props.title ?? 'Unable to load this section'}</h2>
          <p>
            {this.props.description ??
              'An unexpected error occurred while loading this view.'}
          </p>
          {this.state.errorMessage && (
            <p className="view-fallback__detail">{this.state.errorMessage}</p>
          )}
          <div className="view-fallback__actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={this.handleRetry}
            >
              {this.props.retryLabel ?? 'Try Again'}
            </button>
            {this.props.onBack && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  this.handleRetry()
                  this.props.onBack?.()
                }}
              >
                {this.props.backLabel ?? 'Back to Storefront'}
              </button>
            )}
          </div>
        </div>
      </section>
    )
  }
}
