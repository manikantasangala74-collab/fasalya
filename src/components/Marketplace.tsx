import { useEffect, useMemo, useRef, useState } from 'react'
import { getLocalizedProduct, TRANSLATIONS } from '../i18n/translations'
import type {
  CartItem,
  CategoryFilter,
  LanguageCode,
  Product,
  SortOption,
} from '../types/marketplace'
import { ProductCard, ProductCardSkeleton } from './ProductCard'
import './Marketplace.css'

interface MarketplaceProps {
  products: Product[]
  catalogLoading?: boolean
  catalogError?: string | null
  language: LanguageCode
  selectedCategory: CategoryFilter
  searchQuery: string
  etaMinutes: number
  cartItems: CartItem[]
  onCategoryChange: (category: CategoryFilter) => void
  onSearchChange: (value: string) => void
  onRefreshCatalog?: () => void
  onOpenFarmerHub?: () => void
  onOpenProductDetail: (product: Product) => void
  onAddToCart: (product: Product) => void
  onUpdateQuantity: (productId: string, nextQty: number) => void
}

export function Marketplace({
  products,
  catalogLoading = false,
  catalogError = null,
  language,
  selectedCategory,
  searchQuery,
  etaMinutes,
  cartItems,
  onCategoryChange,
  onSearchChange,
  onRefreshCatalog,
  onOpenFarmerHub,
  onOpenProductDetail,
  onAddToCart,
  onUpdateQuantity,
}: MarketplaceProps) {
  const t = TRANSLATIONS[language]
  const [sortBy, setSortBy] = useState<SortOption>('featured')
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const timerRef = useRef<number | null>(null)

  const filterTabs: { id: CategoryFilter; label: string }[] = [
    { id: 'all', label: t.allProduce },
    { id: 'vegetables', label: t.freshVegetables },
    { id: 'fruits', label: t.freshFruits },
    { id: 'grains', label: t.grainsAndCrops },
  ]

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const triggerBriefLoading = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    setIsLoading(true)
    timerRef.current = window.setTimeout(() => {
      setIsLoading(false)
    }, 180)
  }

  const handleCategoryTabClick = (category: CategoryFilter) => {
    if (category === selectedCategory) return
    onCategoryChange(category)
    triggerBriefLoading()
  }

  const handleResetFilters = () => {
    onSearchChange('')
    setSortBy('featured')
    setOnlyAvailable(false)
    onCategoryChange('all')
    triggerBriefLoading()
  }

  const cartQuantityMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of cartItems) {
      map.set(item.product.id, item.quantityKg)
    }
    return map
  }, [cartItems])

  const filteredProducts = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()

    const list = products.filter((product) => {
      if (selectedCategory !== 'all' && product.category !== selectedCategory) {
        return false
      }
      if (onlyAvailable && product.availability === 'out-of-stock') {
        return false
      }
      if (normalizedQuery) {
        const localized = getLocalizedProduct(product, language)
        const searchable = `${product.name} ${localized.name} ${localized.description} ${product.farmerName} ${product.location} ${localized.location} ${product.grade} ${localized.grade} ${product.category}`.toLowerCase()
        return searchable.includes(normalizedQuery)
      }
      return true
    })

    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => a.pricePerKg - b.pricePerKg)
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => b.pricePerKg - a.pricePerKg)
    }
    return list
  }, [products, language, selectedCategory, onlyAvailable, searchQuery, sortBy])

  return (
    <section className="qcom-market section-block" id="marketplace">
      <div className="container">
        <div className="section-heading-row">
          <div>
            <span className="section-kicker">{t.todaysHarvest}</span>
            <h2 className="section-title-sm">
              {searchQuery.trim()
                ? `${t.resultsFor} "${searchQuery.trim()}"`
                : t.freshPicksNearYou}
            </h2>
          </div>

          <span className="qcom-market__count">
            {filteredProducts.length} {t.itemsCountSuffix}
          </span>
        </div>

        <div className="qcom-market__toolbar">
          <div className="qcom-tabs" role="tablist" aria-label={t.shopByCategory}>
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selectedCategory === tab.id}
                className={`qcom-tab ${selectedCategory === tab.id ? 'qcom-tab--active' : ''}`}
                onClick={() => handleCategoryTabClick(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="qcom-market__right-controls">
            <label className="qcom-stock-toggle">
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
              />
              <span>{t.inStockOnly}</span>
            </label>

            <select
              className="qcom-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label={t.sortRelevance}
            >
              <option value="featured">{t.sortRelevance}</option>
              <option value="price-asc">{t.sortPriceAsc}</option>
              <option value="price-desc">{t.sortPriceDesc}</option>
            </select>
          </div>
        </div>

        {catalogLoading || isLoading ? (
          <div className="qcom-product-grid" aria-busy="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </div>
        ) : catalogError && products.length === 0 ? (
          <div className="qcom-empty" role="alert">
            <h3>{t.emptyMarketplaceTitle}</h3>
            <p>{catalogError}</p>
            {onRefreshCatalog && (
              <div className="qcom-empty__actions">
                <button type="button" className="btn btn-primary" onClick={onRefreshCatalog}>
                  {t.emptyMarketplaceRefreshBtn}
                </button>
              </div>
            )}
          </div>
        ) : products.length === 0 ? (
          <div className="qcom-empty" role="status">
            <h3>{t.emptyMarketplaceTitle}</h3>
            <p>{t.emptyMarketplaceDesc}</p>
            <div className="qcom-empty__actions">
              {onRefreshCatalog && (
                <button type="button" className="btn btn-primary" onClick={onRefreshCatalog}>
                  {t.emptyMarketplaceRefreshBtn}
                </button>
              )}
              {onOpenFarmerHub && (
                <button type="button" className="btn btn-secondary" onClick={onOpenFarmerHub}>
                  {t.navFarmer}
                </button>
              )}
            </div>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="qcom-empty">
            <h3>{t.noMatchTitle}</h3>
            <p>{t.noMatchDesc}</p>
            <button type="button" className="btn btn-primary" onClick={handleResetFilters}>
              {t.showAllProduce}
            </button>
          </div>
        ) : (
          <div className="qcom-product-grid">
            {filteredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                language={language}
                etaMinutes={etaMinutes}
                quantityInCart={cartQuantityMap.get(product.id) ?? 0}
                onOpenDetail={onOpenProductDetail}
                onAddToCart={onAddToCart}
                onUpdateQuantity={onUpdateQuantity}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
