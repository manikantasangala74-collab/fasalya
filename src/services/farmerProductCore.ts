import type { SupabaseClient } from '@supabase/supabase-js'
import type { Product } from '../types/marketplace.ts'
import {
  buildFarmerStorageObjectPath,
  buildSupabaseProductPayload,
  deriveAvailabilityFromStock,
  extractOwnedStoragePath,
  filterVerifiedMarketplaceProducts,
  mapSupabaseProductRow,
  PRODUCT_IMAGES_BUCKET,
  type FarmerProductInput,
  type PublicVerifiedFarmerRow,
  type SupabaseProductRow,
  validateProductImageFile,
} from './farmerProductUtils.ts'

export type { FarmerProductInput, PublicVerifiedFarmerRow, SupabaseProductRow }

const PRODUCT_COLUMNS =
  'id, farmer_id, name, slug, category, description, price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg, unit_label, stock_kg, availability, location, harvest_date, harvest_window, grade, image_url, image_alt, is_active, created_at, updated_at'

const PUBLIC_FARMER_COLUMNS =
  'id, farmer_name, farm_name, district, state, primary_crops, is_verified'

export function createFarmerProductService(client: Pick<SupabaseClient, 'from' | 'storage'>) {
  return {
    /**
     * Uploads a product image into the `product-images` bucket under `<auth.uid()>/...`,
     * honoring the hardened farmer storage RLS policies.
     */
    async uploadProductImage(
      userId: string,
      file: Pick<File, 'name' | 'type' | 'size'> | File,
    ): Promise<string> {
      const validationIssue = validateProductImageFile(file)
      if (validationIssue === 'required') {
        throw new Error('Please choose a product image file to upload.')
      }
      if (validationIssue === 'invalid-type') {
        throw new Error('Only JPG, PNG, and WEBP product images are supported.')
      }
      if (validationIssue === 'too-large') {
        throw new Error('Product image must be 5 MB or smaller.')
      }

      const objectPath = buildFarmerStorageObjectPath(userId, file.name, file.type)
      const { error: uploadError } = await client.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .upload(objectPath, file as File, {
          contentType: file.type,
          upsert: false,
        })

      if (uploadError) {
        throw new Error(uploadError.message)
      }

      const { data: urlData } = client.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .getPublicUrl(objectPath)

      if (!urlData?.publicUrl) {
        throw new Error('Unable to generate public URL for uploaded product image.')
      }

      return urlData.publicUrl
    },

    /**
     * Fetches active listings strictly from verified farmers (`public_farmer_profiles`).
     * Pending/rejected farmer listings and paused items are excluded even if the caller
     * is signed in as an unverified farmer.
     */
    async fetchPublicVerifiedProducts(): Promise<Product[]> {
      const [productsRes, farmersRes] = await Promise.all([
        client
          .from('products')
          .select(PRODUCT_COLUMNS)
          .eq('is_active', true)
          .order('created_at', { ascending: false }),
        client.from('public_farmer_profiles').select(PUBLIC_FARMER_COLUMNS),
      ])

      if (productsRes.error) {
        throw new Error(productsRes.error.message)
      }
      if (farmersRes.error) {
        throw new Error(farmersRes.error.message)
      }

      return filterVerifiedMarketplaceProducts(
        (productsRes.data ?? []) as SupabaseProductRow[],
        (farmersRes.data ?? []) as PublicVerifiedFarmerRow[],
      )
    },

    /**
     * Fetches all products owned by the signed-in farmer (including paused and
     * pending-verification items for Farmer Dashboard management).
     */
    async fetchFarmerOwnProducts(
      farmerProfileId: string,
      farmerInfo: {
        farmerName: string
        farmName?: string
        isVerified: boolean
      },
    ): Promise<Product[]> {
      const { data, error } = await client
        .from('products')
        .select(PRODUCT_COLUMNS)
        .eq('farmer_id', farmerProfileId)
        .order('created_at', { ascending: false })

      if (error) {
        throw new Error(error.message)
      }

      return ((data ?? []) as SupabaseProductRow[]).map((row) =>
        mapSupabaseProductRow(row, farmerInfo),
      )
    },

    /**
     * Creates a new product in `public.products` associated with the authenticated farmer.
     */
    async createFarmerProduct(
      farmerProfileId: string,
      input: FarmerProductInput,
      farmerInfo: {
        farmerName: string
        farmName?: string
        isVerified: boolean
      },
    ): Promise<Product> {
      const payload = buildSupabaseProductPayload(
        farmerProfileId,
        input,
        farmerInfo.farmerName,
      )

      const { data, error } = await client
        .from('products')
        .insert(payload)
        .select(PRODUCT_COLUMNS)
        .single()

      if (error) {
        throw new Error(error.message)
      }

      return mapSupabaseProductRow(data as SupabaseProductRow, farmerInfo)
    },

    /**
     * Updates an existing product owned by the authenticated farmer.
     * Best-effort removes replaced Storage objects when a new image URL is supplied.
     */
    async updateFarmerProduct(
      productId: string,
      userId: string,
      farmerProfileId: string,
      input: FarmerProductInput,
      farmerInfo: {
        farmerName: string
        farmName?: string
        isVerified: boolean
      },
      previousImageUrl?: string,
    ): Promise<Product> {
      const payload = buildSupabaseProductPayload(
        farmerProfileId,
        input,
        farmerInfo.farmerName,
      )

      const { data, error } = await client
        .from('products')
        .update(payload)
        .eq('id', productId)
        .eq('farmer_id', farmerProfileId)
        .select(PRODUCT_COLUMNS)
        .single()

      if (error) {
        throw new Error(error.message)
      }

      if (previousImageUrl && previousImageUrl !== input.imageUrl) {
        const oldPath = extractOwnedStoragePath(previousImageUrl, userId)
        if (oldPath) {
          await client.storage.from(PRODUCT_IMAGES_BUCKET).remove([oldPath]).catch(() => undefined)
        }
      }

      return mapSupabaseProductRow(data as SupabaseProductRow, farmerInfo)
    },

    /**
     * Updates product price and available stock directly (`sync_product_availability()`
     * trigger also enforces matching DB availability status).
     */
    async updateFarmerProductStockAndPrice(
      productId: string,
      farmerProfileId: string,
      updates: {
        stockQty: number
        price?: number
        mrp?: number
        isActive?: boolean
      },
      farmerInfo: {
        farmerName: string
        farmName?: string
        isVerified: boolean
      },
    ): Promise<Product> {
      const safeStock = Math.max(0, Math.floor(updates.stockQty))
      const patch: Record<string, unknown> = {
        stock_kg: safeStock,
        availability: deriveAvailabilityFromStock(safeStock),
      }
      if (typeof updates.price === 'number' && Number.isFinite(updates.price) && updates.price > 0) {
        const safePrice = Number(updates.price.toFixed(2))
        patch.price_per_kg = safePrice
        patch.mrp_per_kg = Number(Math.max(safePrice, updates.mrp ?? safePrice).toFixed(2))
      }
      if (typeof updates.isActive === 'boolean') {
        patch.is_active = updates.isActive
      }

      const { data, error } = await client
        .from('products')
        .update(patch)
        .eq('id', productId)
        .eq('farmer_id', farmerProfileId)
        .select(PRODUCT_COLUMNS)
        .single()

      if (error) {
        throw new Error(error.message)
      }

      return mapSupabaseProductRow(data as SupabaseProductRow, farmerInfo)
    },

    /**
     * Deletes an owned product from `public.products` and best-effort removes its
     * owned object in `product-images`.
     */
    async deleteFarmerProduct(
      productId: string,
      userId: string,
      farmerProfileId: string,
      imageUrl?: string,
    ): Promise<void> {
      const { error } = await client
        .from('products')
        .delete()
        .eq('id', productId)
        .eq('farmer_id', farmerProfileId)

      if (error) {
        throw new Error(error.message)
      }

      if (imageUrl) {
        const ownedPath = extractOwnedStoragePath(imageUrl, userId)
        if (ownedPath) {
          await client.storage.from(PRODUCT_IMAGES_BUCKET).remove([ownedPath]).catch(() => undefined)
        }
      }
    },
  }
}
