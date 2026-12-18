import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildFarmerStorageObjectPath,
  deriveAvailabilityFromStock,
  deriveProductListingStatus,
  extractOwnedStoragePath,
  filterVerifiedMarketplaceProducts,
  MAX_PRODUCT_IMAGE_BYTES,
  parseProductUnit,
  validateFarmerProductInput,
  validateProductImageFile,
  type PublicVerifiedFarmerRow,
  type SupabaseProductRow,
} from '../src/services/farmerProductUtils.ts'
import { createFarmerProductService } from '../src/services/farmerProductCore.ts'

interface RecordedOp {
  table?: string
  action: string
  payload?: unknown
  filters?: Record<string, unknown>
}

function createMockSupabase(options?: {
  productRows?: SupabaseProductRow[]
  verifiedFarmers?: PublicVerifiedFarmerRow[]
  insertResult?: SupabaseProductRow
  updateResult?: SupabaseProductRow
  uploadError?: { message: string } | null
  insertError?: { message: string } | null
  updateError?: { message: string } | null
  deleteError?: { message: string } | null
}) {
  const ops: RecordedOp[] = []
  const removedPaths: string[] = []
  const uploadedPaths: string[] = []

  const client = {
    from(table: string) {
      const filters: Record<string, unknown> = {}
      const state: { action: string; payload?: unknown } = { action: 'select' }

      const chain = {
        select() {
          return chain
        },
        insert(payload: unknown) {
          state.action = 'insert'
          state.payload = payload
          return chain
        },
        update(payload: unknown) {
          state.action = 'update'
          state.payload = payload
          return chain
        },
        delete() {
          state.action = 'delete'
          return chain
        },
        eq(col: string, val: unknown) {
          filters[col] = val
          return chain
        },
        order() {
          ops.push({ table, action: state.action, filters: { ...filters } })
          if (table === 'products') {
            return Promise.resolve({
              data: options?.productRows ?? [],
              error: null,
            })
          }
          return Promise.resolve({ data: [], error: null })
        },
        single() {
          ops.push({
            table,
            action: state.action,
            payload: state.payload,
            filters: { ...filters },
          })
          if (state.action === 'insert') {
            if (options?.insertError) {
              return Promise.resolve({ data: null, error: options.insertError })
            }
            return Promise.resolve({
              data: options?.insertResult ?? null,
              error: null,
            })
          }
          if (options?.updateError) {
            return Promise.resolve({ data: null, error: options.updateError })
          }
          return Promise.resolve({
            data: options?.updateResult ?? null,
            error: null,
          })
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?:
            | ((value: { data: unknown; error: { message: string } | null }) =>
                | TResult1
                | PromiseLike<TResult1>)
            | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          ops.push({
            table,
            action: state.action,
            payload: state.payload,
            filters: { ...filters },
          })
          let result: { data: unknown; error: { message: string } | null }
          if (table === 'public_farmer_profiles') {
            result = { data: options?.verifiedFarmers ?? [], error: null }
          } else if (state.action === 'delete') {
            result = { data: null, error: options?.deleteError ?? null }
          } else {
            result = { data: options?.productRows ?? [], error: null }
          }
          return Promise.resolve(result).then(onfulfilled, onrejected)
        },
      }
      return chain
    },
    storage: {
      from(bucket: string) {
        assert.equal(bucket, 'product-images')
        return {
          upload(path: string) {
            uploadedPaths.push(path)
            if (options?.uploadError) {
              return Promise.resolve({ data: null, error: options.uploadError })
            }
            return Promise.resolve({ data: { path }, error: null })
          },
          getPublicUrl(path: string) {
            return {
              data: {
                publicUrl: `https://example.supabase.co/storage/v1/object/public/product-images/${path}`,
              },
            }
          },
          remove(paths: string[]) {
            removedPaths.push(...paths)
            return Promise.resolve({ data: paths, error: null })
          },
        }
      },
    },
  }

  return {
    client: client as unknown as Parameters<typeof createFarmerProductService>[0],
    ops,
    uploadedPaths,
    removedPaths,
  }
}

describe('Farmer Product Management', () => {
  it('validates and uploads product images under authenticated farmer uid folder', async () => {
    const mock = createMockSupabase()
    const service = createFarmerProductService(mock.client)

    const validFile = new File([new Uint8Array([1, 2, 3, 4])], 'Tomato Photo.jpg', {
      type: 'image/jpeg',
    })
    const url = await service.uploadProductImage('farmer-auth-uid-1', validFile)

    assert.equal(mock.uploadedPaths.length, 1)
    assert.ok(mock.uploadedPaths[0].startsWith('farmer-auth-uid-1/'))
    assert.ok(mock.uploadedPaths[0].endsWith('.jpg'))
    assert.ok(url.includes('/product-images/farmer-auth-uid-1/'))

    const invalidMime = validateProductImageFile({
      name: 'bad.svg',
      type: 'image/svg+xml',
      size: 100,
    })
    assert.equal(invalidMime, 'invalid-type')

    const oversized = validateProductImageFile({
      name: 'huge.png',
      type: 'image/png',
      size: MAX_PRODUCT_IMAGE_BYTES + 1,
    })
    assert.equal(oversized, 'too-large')

    const builtPath = buildFarmerStorageObjectPath(
      'uid-123',
      'Fresh Spinach (1).webp',
      'image/webp',
      '1000',
    )
    assert.equal(builtPath, 'uid-123/1000-fresh-spinach-1.webp')
  })

  it('adds products associated with the farmer profile and optional harvest date', async () => {
    const createdRow: SupabaseProductRow = {
      id: 'prod-uuid-1',
      farmer_id: 'fp-uuid-1',
      name: 'Organic Basmati Paddy',
      category: 'grains',
      description: 'Sun-dried heirloom rice crop',
      price_per_kg: 110,
      mrp_per_kg: 130,
      bulk_price_per_kg: 96,
      min_bulk_kg: 10,
      unit_label: '1 quintal',
      stock_kg: 45,
      availability: 'in-stock',
      location: 'Karnal, Haryana',
      harvest_date: '2026-11-28',
      harvest_window: 'Fresh Harvest',
      grade: 'Grade A',
      image_url:
        'https://example.supabase.co/storage/v1/object/public/product-images/uid-1/rice.jpg',
      image_alt: 'Organic Basmati Paddy - Harpreet Singh',
      is_active: true,
    }

    const mock = createMockSupabase({ insertResult: createdRow })
    const service = createFarmerProductService(mock.client)

    const result = await service.createFarmerProduct(
      'fp-uuid-1',
      {
        name: 'Organic Basmati Paddy',
        category: 'grains',
        description: 'Sun-dried heirloom rice crop',
        price: 110,
        mrp: 130,
        bulkPrice: 96,
        minBulkQty: 10,
        unit: 'quintal',
        stockQty: 45,
        harvestDate: '2026-11-28',
        location: 'Karnal, Haryana',
        imageUrl: createdRow.image_url,
      },
      {
        farmerName: 'Harpreet Singh',
        farmName: 'Satluj Grain Farms',
        isVerified: true,
      },
    )

    assert.equal(result.id, 'prod-uuid-1')
    assert.equal(result.category, 'grains')
    assert.equal(result.unit, 'quintal')
    assert.equal(parseProductUnit(result.unitLabel), 'quintal')
    assert.equal(result.harvestDate, '2026-11-28')
    assert.equal(result.availability, 'in-stock')

    const insertOp = mock.ops.find((op) => op.action === 'insert')
    assert.ok(insertOp)
    assert.equal((insertOp.payload as Record<string, unknown>).farmer_id, 'fp-uuid-1')
    assert.equal((insertOp.payload as Record<string, unknown>).unit_label, '1 quintal')
  })

  it('edits products, removes old farmer-owned image, and syncs stock availability', async () => {
    const updatedRow: SupabaseProductRow = {
      id: 'prod-uuid-2',
      farmer_id: 'fp-uuid-1',
      name: 'Hydroponic Roma Tomatoes',
      category: 'vegetables',
      description: 'Updated batch notes',
      price_per_kg: 55,
      mrp_per_kg: 65,
      bulk_price_per_kg: 46,
      min_bulk_kg: 10,
      unit_label: '1 kg',
      stock_kg: 12,
      availability: 'limited',
      location: 'Nashik, Maharashtra',
      harvest_date: null,
      harvest_window: 'Morning Pick',
      grade: 'Grade A',
      image_url:
        'https://example.supabase.co/storage/v1/object/public/product-images/uid-1/new.webp',
      image_alt: 'Hydroponic Roma Tomatoes - Ramesh Patil',
      is_active: true,
    }

    const mock = createMockSupabase({ updateResult: updatedRow })
    const service = createFarmerProductService(mock.client)

    const oldUrl =
      'https://example.supabase.co/storage/v1/object/public/product-images/uid-1/old.jpg'
    const edited = await service.updateFarmerProduct(
      'prod-uuid-2',
      'uid-1',
      'fp-uuid-1',
      {
        name: 'Hydroponic Roma Tomatoes',
        category: 'vegetables',
        description: 'Updated batch notes',
        price: 55,
        mrp: 65,
        bulkPrice: 46,
        minBulkQty: 10,
        unit: 'kg',
        stockQty: 12,
        harvestDate: null,
        location: 'Nashik, Maharashtra',
        imageUrl: updatedRow.image_url,
      },
      { farmerName: 'Ramesh Patil', isVerified: true },
      oldUrl,
    )

    assert.equal(edited.stockKg, 12)
    assert.equal(edited.availability, 'limited')
    assert.deepEqual(mock.removedPaths, ['uid-1/old.jpg'])

    assert.equal(deriveAvailabilityFromStock(0), 'out-of-stock')
    assert.equal(deriveAvailabilityFromStock(1), 'limited')
    assert.equal(deriveAvailabilityFromStock(25), 'limited')
    assert.equal(deriveAvailabilityFromStock(26), 'in-stock')

    const stockUpdatedRow: SupabaseProductRow = {
      ...updatedRow,
      stock_kg: 40,
      availability: 'in-stock',
      price_per_kg: 72,
      mrp_per_kg: 72,
    }
    const stockMock = createMockSupabase({ updateResult: stockUpdatedRow })
    const stockService = createFarmerProductService(stockMock.client)

    const afterRestock = await stockService.updateFarmerProductStockAndPrice(
      'prod-uuid-2',
      'fp-uuid-1',
      { stockQty: 40, price: 72, mrp: 65 },
      { farmerName: 'Ramesh Patil', isVerified: true },
    )

    assert.equal(afterRestock.stockKg, 40)
    assert.equal(afterRestock.availability, 'in-stock')
    const patchOp = stockMock.ops.find((op) => op.action === 'update')
    assert.equal((patchOp?.payload as Record<string, unknown>).mrp_per_kg, 72)
  })

  it('deletes owned products and ignores cross-farmer storage paths', async () => {
    const ownedImage =
      'https://example.supabase.co/storage/v1/object/public/product-images/uid-1/lot.png'
    const otherFarmerImage =
      'https://example.supabase.co/storage/v1/object/public/product-images/uid-other/lot.png'

    assert.equal(extractOwnedStoragePath(ownedImage, 'uid-1'), 'uid-1/lot.png')
    assert.equal(extractOwnedStoragePath(otherFarmerImage, 'uid-1'), null)

    const mock = createMockSupabase()
    const service = createFarmerProductService(mock.client)
    await service.deleteFarmerProduct('prod-uuid-9', 'uid-1', 'fp-uuid-1', ownedImage)

    const deleteOp = mock.ops.find((op) => op.action === 'delete')
    assert.deepEqual(deleteOp?.filters, { id: 'prod-uuid-9', farmer_id: 'fp-uuid-1' })
    assert.deepEqual(mock.removedPaths, ['uid-1/lot.png'])
  })

  it('exposes only active products from verified farmers in Customer Marketplace', async () => {
    const productRows: SupabaseProductRow[] = [
      {
        id: 'p-verified-live',
        farmer_id: 'fp-verified',
        name: 'Verified Alphonso Mango',
        category: 'fruits',
        description: 'Naturally ripened',
        price_per_kg: 180,
        mrp_per_kg: 210,
        bulk_price_per_kg: 155,
        min_bulk_kg: 5,
        unit_label: '1 piece',
        stock_kg: 30,
        availability: 'in-stock',
        location: 'Ratnagiri, Maharashtra',
        harvest_date: '2026-12-01',
        harvest_window: 'Dawn Pick',
        grade: 'Premium',
        image_url: 'https://example.com/mango.jpg',
        image_alt: 'Mango',
        is_active: true,
      },
      {
        id: 'p-pending-hidden',
        farmer_id: 'fp-pending',
        name: 'Pending Farmer Spinach',
        category: 'vegetables',
        description: 'Should stay hidden',
        price_per_kg: 30,
        mrp_per_kg: 35,
        bulk_price_per_kg: 25,
        min_bulk_kg: 10,
        unit_label: '1 gram',
        stock_kg: 50,
        availability: 'in-stock',
        location: 'Pune, Maharashtra',
        harvest_date: null,
        harvest_window: 'Morning Pick',
        grade: 'Grade A',
        image_url: 'https://example.com/spinach.jpg',
        image_alt: 'Spinach',
        is_active: true,
      },
      {
        id: 'p-paused-hidden',
        farmer_id: 'fp-verified',
        name: 'Paused Wheat Batch',
        category: 'grains',
        description: 'Paused by farmer',
        price_per_kg: 48,
        mrp_per_kg: 54,
        bulk_price_per_kg: 42,
        min_bulk_kg: 10,
        unit_label: '1 kg',
        stock_kg: 100,
        availability: 'in-stock',
        location: 'Indore, MP',
        harvest_date: null,
        harvest_window: 'Fresh Harvest',
        grade: 'Grade A',
        image_url: 'https://example.com/wheat.jpg',
        image_alt: 'Wheat',
        is_active: false,
      },
    ]

    const verifiedFarmers: PublicVerifiedFarmerRow[] = [
      {
        id: 'fp-verified',
        farmer_name: 'Vikram Sawant',
        farm_name: 'Konkan Coast Orchards',
        district: 'Ratnagiri',
        state: 'Maharashtra',
        primary_crops: 'Alphonso Mangoes',
        is_verified: true,
      },
    ]

    const visible = filterVerifiedMarketplaceProducts(productRows, verifiedFarmers)
    assert.equal(visible.length, 1)
    assert.equal(visible[0].id, 'p-verified-live')
    assert.equal(visible[0].farmerVerified, true)
    assert.equal(visible[0].farmName, 'Konkan Coast Orchards')
    assert.equal(visible[0].unit, 'piece')

    const mock = createMockSupabase({
      productRows: [productRows[0]],
      verifiedFarmers,
    })
    const service = createFarmerProductService(mock.client)
    const fetched = await service.fetchPublicVerifiedProducts()
    assert.equal(fetched.length, 1)
    assert.equal(fetched[0].name, 'Verified Alphonso Mango')

    assert.equal(deriveProductListingStatus('pending', true), 'pending_farmer')
    assert.equal(deriveProductListingStatus('rejected', true), 'rejected_farmer')
    assert.equal(deriveProductListingStatus('approved', false), 'paused')
    assert.equal(deriveProductListingStatus('approved', true), 'live')

    assert.equal(
      validateFarmerProductInput({
        name: '',
        location: 'Pune',
        price: 20,
        stockQty: 5,
        imageUrl: 'x',
      }),
      'name',
    )
    assert.equal(
      validateFarmerProductInput({
        name: 'Tomato',
        location: 'Pune',
        price: 0,
        stockQty: 5,
        imageUrl: 'x',
      }),
      'price',
    )
  })
})
