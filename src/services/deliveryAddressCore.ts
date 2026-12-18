import type { SupabaseClient } from '@supabase/supabase-js'
import {
  buildDeliveryAddressPayload,
  type DeliveryAddressInput,
  type DeliveryAddressRecord,
  mapDeliveryAddressRow,
  type SupabaseDeliveryAddressRow,
} from './deliveryAddressUtils.ts'

export type {
  DeliveryAddressInput,
  DeliveryAddressRecord,
  SupabaseDeliveryAddressRow,
}

const DELIVERY_ADDRESS_COLUMNS =
  'id, user_id, label, recipient_name, phone, address_line, area, city, state, pincode, hub_name, estimated_eta_minutes, is_default, created_at, updated_at'

export function createDeliveryAddressService(
  client: Pick<SupabaseClient, 'from'>,
) {
  return {
    /**
     * Fetches all delivery addresses belonging to the signed-in user, default first.
     */
    async listDeliveryAddresses(userId: string): Promise<DeliveryAddressRecord[]> {
      if (!userId.trim()) {
        throw new Error('Authentication required to load saved delivery addresses.')
      }

      const { data, error } = await client
        .from('delivery_addresses')
        .select(DELIVERY_ADDRESS_COLUMNS)
        .eq('user_id', userId)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false })

      if (error) {
        throw new Error(error.message)
      }

      return ((data ?? []) as SupabaseDeliveryAddressRow[]).map(
        mapDeliveryAddressRow,
      )
    },

    /**
     * Creates a new delivery address owned by `userId`. If `isDefault` is true,
     * existing default flags for that user are cleared first.
     */
    async createDeliveryAddress(
      userId: string,
      input: DeliveryAddressInput,
    ): Promise<DeliveryAddressRecord> {
      if (!userId.trim()) {
        throw new Error('Authentication required to save a delivery address.')
      }

      const payload = buildDeliveryAddressPayload(userId, input, true)

      if (input.isDefault) {
        const { error: resetError } = await client
          .from('delivery_addresses')
          .update({ is_default: false })
          .eq('user_id', userId)
          .eq('is_default', true)

        if (resetError) {
          throw new Error(resetError.message)
        }
      }

      const { data, error } = await client
        .from('delivery_addresses')
        .insert(payload)
        .select(DELIVERY_ADDRESS_COLUMNS)
        .single()

      if (error) {
        throw new Error(error.message)
      }

      return mapDeliveryAddressRow(data as SupabaseDeliveryAddressRow)
    },

    /**
     * Updates an existing delivery address strictly scoped to `(addressId, userId)`.
     */
    async updateDeliveryAddress(
      addressId: string,
      userId: string,
      input: DeliveryAddressInput,
    ): Promise<DeliveryAddressRecord> {
      if (!userId.trim() || !addressId.trim()) {
        throw new Error('Address ID and authentication are required.')
      }

      const payload = buildDeliveryAddressPayload(userId, input, false)

      if (input.isDefault) {
        const { error: resetError } = await client
          .from('delivery_addresses')
          .update({ is_default: false })
          .eq('user_id', userId)
          .eq('is_default', true)

        if (resetError) {
          throw new Error(resetError.message)
        }
      }

      const { data, error } = await client
        .from('delivery_addresses')
        .update(payload)
        .eq('id', addressId)
        .eq('user_id', userId)
        .select(DELIVERY_ADDRESS_COLUMNS)
        .single()

      if (error) {
        throw new Error(error.message)
      }

      return mapDeliveryAddressRow(data as SupabaseDeliveryAddressRow)
    },

    /**
     * Promotes one saved address to default for the authenticated user.
     */
    async setDefaultDeliveryAddress(
      addressId: string,
      userId: string,
    ): Promise<DeliveryAddressRecord> {
      if (!userId.trim() || !addressId.trim()) {
        throw new Error('Address ID and authentication are required.')
      }

      const { error: resetError } = await client
        .from('delivery_addresses')
        .update({ is_default: false })
        .eq('user_id', userId)
        .eq('is_default', true)

      if (resetError) {
        throw new Error(resetError.message)
      }

      const { data, error } = await client
        .from('delivery_addresses')
        .update({ is_default: true })
        .eq('id', addressId)
        .eq('user_id', userId)
        .select(DELIVERY_ADDRESS_COLUMNS)
        .single()

      if (error) {
        throw new Error(error.message)
      }

      return mapDeliveryAddressRow(data as SupabaseDeliveryAddressRow)
    },

    /**
     * Deletes a saved delivery address owned by the signed-in user.
     */
    async deleteDeliveryAddress(addressId: string, userId: string): Promise<void> {
      if (!userId.trim() || !addressId.trim()) {
        throw new Error('Address ID and authentication are required.')
      }

      const { error } = await client
        .from('delivery_addresses')
        .delete()
        .eq('id', addressId)
        .eq('user_id', userId)

      if (error) {
        throw new Error(error.message)
      }
    },
  }
}
