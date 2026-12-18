import heroFarmImg from '../assets/images/hero-farm.webp'
import { TRANSLATIONS } from '../i18n/translations'
import type { Category, CategoryFilter, LanguageCode } from '../types/marketplace'
import './Categories.css'

interface CategoriesProps {
  categories: Category[]
  language: LanguageCode
  selectedCategory: CategoryFilter
  onSelectCategory: (categoryId: CategoryFilter) => void
}

export function Categories({
  categories,
  language,
  selectedCategory,
  onSelectCategory,
}: CategoriesProps) {
  const t = TRANSLATIONS[language]

  const getLocalizedCategoryName = (id: Category['id'], fallback: string) => {
    if (id === 'vegetables') return t.freshVegetables
    if (id === 'fruits') return t.freshFruits
    if (id === 'grains') return t.grainsAndCrops
    return fallback
  }

  return (
    <section className="qcom-categories section-block" id="categories">
      <div className="container">
        <div className="section-heading-row">
          <div>
            <span className="section-kicker">{t.shopByCategory}</span>
            <h2 className="section-title-sm">{t.categoriesHeading}</h2>
          </div>
          {selectedCategory !== 'all' && (
            <button
              type="button"
              className="view-all-link"
              onClick={() => onSelectCategory('all')}
            >
              {t.allProduce}
            </button>
          )}
        </div>

        <div className="qcom-cat-grid">
          <button
            type="button"
            className={`qcom-cat-tile ${selectedCategory === 'all' ? 'qcom-cat-tile--active' : ''}`}
            onClick={() => onSelectCategory('all')}
          >
            <div className="qcom-cat-tile__thumb">
              <img
                src={heroFarmImg}
                alt={t.allProduce}
                className="qcom-cat-tile__img"
              />
            </div>
            <div className="qcom-cat-tile__copy">
              <span className="qcom-cat-tile__name">{t.allProduce}</span>
              <span className="qcom-cat-tile__meta">{t.allLotsCount}</span>
            </div>
          </button>

          {categories.map((category) => {
            const isSelected = selectedCategory === category.id

            return (
              <button
                key={category.id}
                type="button"
                className={`qcom-cat-tile ${isSelected ? 'qcom-cat-tile--active' : ''}`}
                onClick={() => onSelectCategory(category.id)}
              >
                <div className="qcom-cat-tile__thumb">
                  <img
                    src={category.image}
                    alt={getLocalizedCategoryName(category.id, category.name)}
                    className="qcom-cat-tile__img"
                    loading="lazy"
                  />
                </div>
                <div className="qcom-cat-tile__copy">
                  <span className="qcom-cat-tile__name">
                    {getLocalizedCategoryName(category.id, category.name)}
                  </span>
                  <span className="qcom-cat-tile__meta">
                    {t.categoryOrigins[category.id]}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
