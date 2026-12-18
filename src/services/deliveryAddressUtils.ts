export interface SupabaseDeliveryAddressRow {
  id: string
  user_id: string
  label: string
  recipient_name: string
  phone: string
  address_line: string
  area: string
  city: string
  state: string | null
  pincode: string
  hub_name: string | null
  estimated_eta_minutes: number
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface DeliveryAddressRecord {
  id: string
  userId: string
  label: string
  recipientName: string
  phone: string
  addressLine: string
  area: string
  city: string
  state: string
  pincode: string
  hubName: string
  estimatedEtaMinutes: number
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface DeliveryAddressInput {
  label?: string
  recipientName: string
  phone: string
  addressLine: string
  area: string
  city: string
  state?: string
  pincode: string
  hubName?: string
  estimatedEtaMinutes?: number
  isDefault?: boolean
}

export type DeliveryAddressValidationIssue =
  | 'required'
  | 'phone'
  | 'pincode'
  | 'eta'
  | null

const PINCODE_REGEX = /^[0-9]{6}$/

export function isValidPincode(pincode: string): boolean {
  return PINCODE_REGEX.test(pincode.trim())
}

export function isValidPhoneForAddress(phone: string): boolean {
  const digits = phone.replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

export function validateDeliveryAddressInput(
  input: Pick<
    DeliveryAddressInput,
    'recipientName' | 'phone' | 'addressLine' | 'area' | 'city' | 'pincode' | 'estimatedEtaMinutes'
  >,
): DeliveryAddressValidationIssue {
  if (
    !input.recipientName.trim() ||
    !input.phone.trim() ||
    !input.addressLine.trim() ||
    !input.area.trim() ||
    !input.city.trim() ||
    !input.pincode.trim()
  ) {
    return 'required'
  }

  if (!isValidPhoneForAddress(input.phone)) {
    return 'phone'
  }

  if (!isValidPincode(input.pincode)) {
    return 'pincode'
  }

  if (
    input.estimatedEtaMinutes !== undefined &&
    (!Number.isFinite(input.estimatedEtaMinutes) || input.estimatedEtaMinutes <= 0)
  ) {
    return 'eta'
  }

  return null
}

export function buildDeliveryAddressPayload(
  userId: string,
  input: DeliveryAddressInput,
  includeUserId = true,
): Record<string, unknown> {
  const issue = validateDeliveryAddressInput(input)
  if (issue === 'required') {
    throw new Error(
      'Recipient name, phone, address line, area, city, and PIN code are required.',
    )
  }
  if (issue === 'phone') {
    throw new Error('Please enter a valid 10-to-15 digit phone number.')
  }
  if (issue === 'pincode') {
    throw new Error('Please enter a valid 6-digit PIN code.')
  }
  if (issue === 'eta') {
    throw new Error('Estimated delivery ETA must be greater than zero minutes.')
  }

  const eta = Math.max(
    1,
    Math.floor(input.estimatedEtaMinutes ?? 18),
  )

  const base: Record<string, unknown> = {
    label: (input.label ?? '').trim() || 'Home',
    recipient_name: input.recipientName.trim(),
    phone: input.phone.trim(),
    address_line: input.addressLine.trim(),
    area: input.area.trim(),
    city: input.city.trim(),
    state: (input.state ?? '').trim() || null,
    pincode: input.pincode.trim(),
    hub_name: (input.hubName ?? '').trim() || null,
    estimated_eta_minutes: eta,
    is_default: Boolean(input.isDefault),
  }

  if (includeUserId) {
    base.user_id = userId
  }

  return base
}

export function formatDeliveryAddressSnapshot(
  address: Pick<
    DeliveryAddressRecord,
    'addressLine' | 'area' | 'city' | 'state' | 'pincode'
  >,
): string {
  return [
    address.addressLine,
    address.area,
    address.city,
    address.state,
    address.pincode,
  ]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(', ')
}

export function mapDeliveryAddressRow(
  row: SupabaseDeliveryAddressRow,
): DeliveryAddressRecord {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    recipientName: row.recipient_name,
    phone: row.phone,
    addressLine: row.address_line,
    area: row.area,
    city: row.city,
    state: row.state ?? '',
    pincode: row.pincode,
    hubName: row.hub_name ?? '',
    estimatedEtaMinutes: row.estimated_eta_minutes,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
