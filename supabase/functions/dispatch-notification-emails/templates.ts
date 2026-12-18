import type {
  ClaimedEmailNotification,
  RenderedEmailContent,
  SupportedLanguage,
} from './types.ts'

interface LocalizedCopy {
  tagline: string
  greeting: (name: string) => string
  greetingFallback: string
  referenceLabel: string
  openDashboardCta: string
  footerNote: string
  labels: {
    orderNumber: string
    status: string
    amount: string
    segment: string
    product: string
    farm: string
    location: string
    business: string
    dailyVolume: string
    inquiryType: string
    sender: string
  }
  statuses: Record<string, string>
  events: Record<
    string,
    {
      badge: string
      subject: (meta: Record<string, unknown>, fallbackTitle: string) => string
      heading: string
      lead: (meta: Record<string, unknown>, fallbackBody: string) => string
    }
  >
}

export function normalizeLanguage(raw: string | null | undefined): SupportedLanguage {
  const value = (raw ?? '').trim().toLowerCase()
  if (value === 'kn' || value === 'te' || value === 'hi') {
    return value
  }
  return 'en'
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function asString(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim()
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return ''
}

function asCurrency(value: unknown): string {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN
  if (!Number.isFinite(num) || num <= 0) {
    return ''
  }
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function sanitizeActionUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl.trim())
    if (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    ) {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

function localizeStatus(copy: LocalizedCopy, rawStatus: string): string {
  const normalized = rawStatus.trim().toLowerCase()
  return copy.statuses[normalized] ?? rawStatus
}

const COPY_BY_LANGUAGE: Record<SupportedLanguage, LocalizedCopy> = {
  en: {
    tagline: 'From Farmers to Every Home.',
    greeting: (name) => `Hello ${name},`,
    greetingFallback: 'Hello,',
    referenceLabel: 'Notification Reference',
    openDashboardCta: 'Open FASALYA',
    footerNote:
      'You received this email because email notifications are enabled in your FASALYA account. You can update notification consent anytime in your profile settings.',
    labels: {
      orderNumber: 'Order Number',
      status: 'Status',
      amount: 'Order Total',
      segment: 'Segment',
      product: 'Produce Item',
      farm: 'Farm',
      location: 'Location',
      business: 'Business',
      dailyVolume: 'Daily Volume',
      inquiryType: 'Inquiry Topic',
      sender: 'Submitted By',
    },
    statuses: {
      confirmed: 'Confirmed',
      packed: 'Packed',
      'out-for-delivery': 'Out for Delivery',
      delivered: 'Delivered',
      cancelled: 'Cancelled',
      approved: 'Approved',
      rejected: 'Action Required',
      pending: 'Pending Review',
      new: 'New',
      open: 'Open',
    },
    events: {
      order_confirmed: {
        badge: 'Order Confirmed',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA Order ${orderNum} Confirmed` : t
        },
        heading: 'Your farm-fresh order is confirmed',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const amount = asCurrency(m.total_amount)
          if (orderNum && amount) {
            return `Your FASALYA order ${orderNum} (${amount}) is confirmed and has been routed to verified local farms.`
          }
          return b
        },
      },
      order_status_updated: {
        badge: 'Order Update',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return orderNum && st ? `Order ${orderNum} is now ${st}` : t
        },
        heading: 'Your order status has been updated',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return orderNum && st
            ? `Your order ${orderNum} is currently marked as ${localizeStatus(COPY_BY_LANGUAGE.en, st)}.`
            : b
        },
      },
      order_item_status_updated: {
        badge: 'Item Update',
        subject: (m, t) => {
          const prod = asString(m.product_name)
          const orderNum = asString(m.order_number)
          return prod && orderNum ? `${prod} update for order ${orderNum}` : t
        },
        heading: 'Produce item update in your order',
        lead: (m, b) => {
          const prod = asString(m.product_name)
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return prod && orderNum && st
            ? `${prod} in order ${orderNum} is now ${localizeStatus(COPY_BY_LANGUAGE.en, st)}.`
            : b
        },
      },
      order_cancelled: {
        badge: 'Order Cancelled',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA Order ${orderNum} Cancelled` : t
        },
        heading: 'Your order has been cancelled',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `Your order ${orderNum} has been cancelled and reserved produce stock has been restored.`
            : b
        },
      },
      farmer_new_order: {
        badge: 'New Farm Order',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `New FASALYA Order Received: ${orderNum}` : t
        },
        heading: 'You received a new order',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `A new order (${orderNum}) has been placed for your produce. Please open Farmer Hub to pack and dispatch.`
            : b
        },
      },
      farmer_order_cancelled: {
        badge: 'Buyer Cancelled Order',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `Order ${orderNum} Cancelled by Buyer` : t
        },
        heading: 'An order for your farm was cancelled',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `Order ${orderNum} was cancelled before dispatch and your produce stock has been restored.`
            : b
        },
      },
      farmer_verification_updated: {
        badge: 'Verification Decision',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          const st = asString(m.verification_status)
          if (farm && st === 'approved') return `Farm Verified on FASALYA: ${farm}`
          if (farm && st === 'rejected') return `Verification Update Required: ${farm}`
          return t
        },
        heading: 'Update on your farmer verification',
        lead: (m, b) => {
          const farm = asString(m.farm_name)
          const st = asString(m.verification_status)
          if (farm && st === 'approved') {
            return `Congratulations! Your farm "${farm}" is now verified and your active produce listings are live to customers.`
          }
          if (farm && st === 'rejected') {
            return `Your verification application for "${farm}" requires updates before your produce listings can go live.`
          }
          return b
        },
      },
      farmer_registered: {
        badge: 'Admin Alert · Farmer',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `New Farmer Verification Application: ${farm}` : t
        },
        heading: 'New farmer registration pending review',
        lead: (m, b) => {
          const farmer = asString(m.farmer_name)
          const farm = asString(m.farm_name)
          const district = asString(m.district)
          const state = asString(m.state)
          return farmer && farm
            ? `${farmer} submitted a farmer verification application for "${farm}" (${[district, state].filter(Boolean).join(', ')}).`
            : b
        },
      },
      bulk_inquiry_submitted: {
        badge: 'Admin Alert · Wholesale',
        subject: (m, t) => {
          const biz = asString(m.business_name)
          return biz ? `New Bulk Procurement Inquiry: ${biz}` : t
        },
        heading: 'New wholesale / bulk supply inquiry',
        lead: (m, b) => {
          const biz = asString(m.business_name)
          const vol = asString(m.daily_volume)
          return biz
            ? `${biz} submitted a bulk produce procurement inquiry${vol ? ` (${vol})` : ''}.`
            : b
        },
      },
      contact_inquiry_submitted: {
        badge: 'Admin Alert · Support',
        subject: (m, t) => {
          const sender = asString(m.full_name)
          return sender ? `New Support Inquiry from ${sender}` : t
        },
        heading: 'New contact & support message',
        lead: (m, b) => {
          const sender = asString(m.full_name)
          const topic = asString(m.inquiry_type)
          return sender
            ? `${sender} submitted a${topic ? ` "${topic}"` : ''} support inquiry.`
            : b
        },
      },
    },
  },
  kn: {
    tagline: 'ರೈತರಿಂದ ಪ್ರತಿ ಮನೆಗೆ.',
    greeting: (name) => `ನಮಸ್ಕಾರ ${name},`,
    greetingFallback: 'ನಮಸ್ಕಾರ,',
    referenceLabel: 'ಅಧಿಸೂಚನೆ ಉಲ್ಲೇಖ',
    openDashboardCta: 'FASALYA ತೆರೆಯಿರಿ',
    footerNote:
      'ನಿಮ್ಮ FASALYA ಖಾತೆಯಲ್ಲಿ ಇಮೇಲ್ ಅಧಿಸೂಚನೆಗಳನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿರುವುದರಿಂದ ಈ ಇಮೇಲ್ ಕಳುಹಿಸಲಾಗಿದೆ. ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಸಮ್ಮತಿಯನ್ನು ಯಾವಾಗ ಬೇಕಾದರೂ ನವೀಕರಿಸಬಹುದು.',
    labels: {
      orderNumber: 'ಆರ್ಡರ್ ಸಂಖ್ಯೆ',
      status: 'ಸ್ಥಿತಿ',
      amount: 'ಒಟ್ಟು ಮೊತ್ತ',
      segment: 'ವಿಭಾಗ',
      product: 'ಉತ್ಪನ್ನ',
      farm: 'ಫಾರ್ಮ್',
      location: 'ಸ್ಥಳ',
      business: 'ವ್ಯವಹಾರ',
      dailyVolume: 'ದೈನಂದಿನ ಪ್ರಮಾಣ',
      inquiryType: 'ವಿಷಯ',
      sender: 'ಕಳುಹಿಸಿದವರು',
    },
    statuses: {
      confirmed: 'ದೃಢೀಕರಿಸಲಾಗಿದೆ',
      packed: 'ಪ್ಯಾಕ್ ಮಾಡಲಾಗಿದೆ',
      'out-for-delivery': 'ವಿತರಣೆಗೆ ಹೊರಟಿದೆ',
      delivered: 'ವಿತರಿಸಲಾಗಿದೆ',
      cancelled: 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
      approved: 'ಅನುಮೋದಿಸಲಾಗಿದೆ',
      rejected: 'ಪರಿಷ್ಕರಣೆ ಅಗತ್ಯವಿದೆ',
      pending: 'ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ',
      new: 'ಹೊಸದು',
      open: 'ತೆರೆದಿದೆ',
    },
    events: {
      order_confirmed: {
        badge: 'ಆರ್ಡರ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ಆರ್ಡರ್ ${orderNum} ದೃಢೀಕರಿಸಲಾಗಿದೆ` : t
        },
        heading: 'ನಿಮ್ಮ ತಾಜಾ ಕೃಷಿ ಆರ್ಡರ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const amount = asCurrency(m.total_amount)
          return orderNum && amount
            ? `ನಿಮ್ಮ FASALYA ಆರ್ಡರ್ ${orderNum} (${amount}) ದೃಢೀಕರಿಸಲಾಗಿದ್ದು ಸ್ಥಳೀಯ ರೈತರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ.`
            : b
        },
      },
      order_status_updated: {
        badge: 'ಆರ್ಡರ್ ನವೀಕರಣ',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ಆರ್ಡರ್ ${orderNum} ಸ್ಥಿತಿ ನವೀಕರಣ` : t
        },
        heading: 'ನಿಮ್ಮ ಆರ್ಡರ್ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return orderNum && st
            ? `ನಿಮ್ಮ ಆರ್ಡರ್ ${orderNum} ಈಗ "${localizeStatus(COPY_BY_LANGUAGE.kn, st)}" ಸ್ಥಿತಿಯಲ್ಲಿದೆ.`
            : b
        },
      },
      order_item_status_updated: {
        badge: 'ಉತ್ಪನ್ನ ನವೀಕರಣ',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `ಆರ್ಡರ್ ${orderNum} ಉತ್ಪನ್ನ ಸ್ಥಿತಿ ನವೀಕರಣ` : t
        },
        heading: 'ನಿಮ್ಮ ಆರ್ಡರ್‌ನ ಉತ್ಪನ್ನ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ',
        lead: (m, b) => {
          const prod = asString(m.product_name)
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return prod && orderNum && st
            ? `ಆರ್ಡರ್ ${orderNum} ನಲ್ಲಿರುವ ${prod} ಈಗ "${localizeStatus(COPY_BY_LANGUAGE.kn, st)}" ಸ್ಥಿತಿಯಲ್ಲಿದೆ.`
            : b
        },
      },
      order_cancelled: {
        badge: 'ಆರ್ಡರ್ ರದ್ದು',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ಆರ್ಡರ್ ${orderNum} ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ` : t
        },
        heading: 'ನಿಮ್ಮ ಆರ್ಡರ್ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `ನಿಮ್ಮ ಆರ್ಡರ್ ${orderNum} ರದ್ದುಗೊಳಿಸಲಾಗಿದ್ದು ಸ್ಟಾಕ್ ಅನ್ನು ಮರುಸ್ಥಾಪಿಸಲಾಗಿದೆ.`
            : b
        },
      },
      farmer_new_order: {
        badge: 'ಹೊಸ ರೈತ ಆರ್ಡರ್',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `ಹೊಸ FASALYA ಆರ್ಡರ್: ${orderNum}` : t
        },
        heading: 'ನಿಮ್ಮ ಫಾರ್ಮ್‌ಗೆ ಹೊಸ ಆರ್ಡರ್ ಬಂದಿದೆ',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `ನಿಮ್ಮ ಉತ್ಪನ್ನಗಳಿಗೆ ಹೊಸ ಆರ್ಡರ್ (${orderNum}) ಬಂದಿದೆ. ದಯವಿಟ್ಟು Farmer Hub ನಲ್ಲಿ ಪ್ಯಾಕ್ ಮಾಡಿ ಕಳುಹಿಸಿ.`
            : b
        },
      },
      farmer_order_cancelled: {
        badge: 'ಆರ್ಡರ್ ರದ್ದುಗೊಂಡಿದೆ',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `ಆರ್ಡರ್ ${orderNum} ಖರೀದಿದಾರರಿಂದ ರದ್ದುಗೊಂಡಿದೆ` : t
        },
        heading: 'ನಿಮ್ಮ ಫಾರ್ಮ್‌ನ ಆರ್ಡರ್ ರದ್ದುಗೊಂಡಿದೆ',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `ಆರ್ಡರ್ ${orderNum} ಕಳುಹಿಸುವ ಮುನ್ನವೇ ರದ್ದುಗೊಂಡಿದ್ದು ನಿಮ್ಮ ಉತ್ಪನ್ನದ ಸ್ಟಾಕ್ ಮರುಸ್ಥಾಪಿಸಲಾಗಿದೆ.`
            : b
        },
      },
      farmer_verification_updated: {
        badge: 'ಪರಿಶೀಲನೆ ನಿರ್ಧಾರ',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `FASALYA ರೈತ ಪರಿಶೀಲನೆ ನವೀಕರಣ: ${farm}` : t
        },
        heading: 'ನಿಮ್ಮ ರೈತ ಪರಿಶೀಲನೆ ಸ್ಥಿತಿ ನವೀಕರಣ',
        lead: (m, b) => {
          const farm = asString(m.farm_name)
          const st = asString(m.verification_status)
          if (farm && st === 'approved') {
            return `ಅಭಿನಂದನೆಗಳು! ನಿಮ್ಮ "${farm}" ಫಾರ್ಮ್ ಪರಿಶೀಲನೆಯಾಗಿದ್ದು ಗ್ರಾಹಕರಿಗೆ ಲಭ್ಯವಿದೆ.`
          }
          if (farm && st === 'rejected') {
            return `ನಿಮ್ಮ "${farm}" ಫಾರ್ಮ್ ಅರ್ಜಿಗೆ ಹೆಚ್ಚಿನ ವಿವರಗಳ ಅಗತ್ಯವಿದೆ.`
          }
          return b
        },
      },
      farmer_registered: {
        badge: 'ನಿರ್ವಾಹಕ ಸೂಚನೆ · ರೈತ',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `ಹೊಸ ರೈತ ಪರಿಶೀಲನೆ ಅರ್ಜಿ: ${farm}` : t
        },
        heading: 'ಹೊಸ ರೈತ ನೋಂದಣಿ ಪರಿಶೀಲನೆಗೆ ಬಾಕಿ ಇದೆ',
        lead: (_m, b) => b,
      },
      bulk_inquiry_submitted: {
        badge: 'ನಿರ್ವಾಹಕ ಸೂಚನೆ · ಬಲ್ಕ್',
        subject: (m, t) => {
          const biz = asString(m.business_name)
          return biz ? `ಹೊಸ ಬಲ್ಕ್ ಪೂರೈಕೆ ವಿಚಾರಣೆ: ${biz}` : t
        },
        heading: 'ಹೊಸ ಸಗಟು / ಬಲ್ಕ್ ಪೂರೈಕೆ ವಿಚಾರಣೆ',
        lead: (_m, b) => b,
      },
      contact_inquiry_submitted: {
        badge: 'ನಿರ್ವಾಹಕ ಸೂಚನೆ · ಬೆಂಬಲ',
        subject: (m, t) => {
          const sender = asString(m.full_name)
          return sender ? `${sender} ಅವರಿಂದ ಹೊಸ ಬೆಂಬಲ ಸಂದೇಶ` : t
        },
        heading: 'ಹೊಸ ಸಂಪರ್ಕ ಮತ್ತು ಬೆಂಬಲ ಸಂದೇಶ',
        lead: (_m, b) => b,
      },
    },
  },
  te: {
    tagline: 'రైతుల నుండి ప్రతి ఇంటికి.',
    greeting: (name) => `నమస్కారం ${name},`,
    greetingFallback: 'నమస్కారం,',
    referenceLabel: 'నోటిఫికేషన్ సూచన',
    openDashboardCta: 'FASALYA తెరవండి',
    footerNote:
      'మీ FASALYA ఖాతాలో ఇమెయిల్ నోటిఫికేషన్లు ప్రారంభించబడినందున ఈ ఇమెయిల్ పంపబడింది. మీరు మీ ప్రొఫైల్ సెట్టింగ్‌లలో ఎప్పుడైనా సమ్మతిని మార్చవచ్చు.',
    labels: {
      orderNumber: 'ఆర్డర్ సంఖ్య',
      status: 'స్థితి',
      amount: 'మొత్తం విలువ',
      segment: 'విభాగం',
      product: 'ఉత్పత్తి',
      farm: 'ఫారం',
      location: 'ప్రాంతం',
      business: 'వ్యాపారం',
      dailyVolume: 'రోజువారీ పరిమాణం',
      inquiryType: 'విషయం',
      sender: 'పంపినవారు',
    },
    statuses: {
      confirmed: 'నిర్ధారించబడింది',
      packed: 'ప్యాక్ చేయబడింది',
      'out-for-delivery': 'డెలివరీకి బయలుదేరింది',
      delivered: 'డెలివరీ చేయబడింది',
      cancelled: 'రద్దు చేయబడింది',
      approved: 'ఆమోదించబడింది',
      rejected: 'సవరణ అవసరం',
      pending: 'సమీక్షలో ఉంది',
      new: 'కొత్తది',
      open: 'తెరిచి ఉంది',
    },
    events: {
      order_confirmed: {
        badge: 'ఆర్డర్ నిర్ధారించబడింది',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ఆర్డర్ ${orderNum} నిర్ధారించబడింది` : t
        },
        heading: 'మీ తాజా వ్యవసాయ ఆర్డర్ నిర్ధారించబడింది',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const amount = asCurrency(m.total_amount)
          return orderNum && amount
            ? `మీ FASALYA ఆర్డర్ ${orderNum} (${amount}) నిర్ధారించబడి స్థానిక రైతులకు పంపబడింది.`
            : b
        },
      },
      order_status_updated: {
        badge: 'ఆర్డర్ అప్‌డేట్',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ఆర్డర్ ${orderNum} స్థితి అప్‌డేట్` : t
        },
        heading: 'మీ ఆర్డర్ స్థితి నవీకరించబడింది',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return orderNum && st
            ? `మీ ఆర్డర్ ${orderNum} ఇప్పుడు "${localizeStatus(COPY_BY_LANGUAGE.te, st)}" స్థితిలో ఉంది.`
            : b
        },
      },
      order_item_status_updated: {
        badge: 'ఉత్పత్తి అప్‌డేట్',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `ఆర్డర్ ${orderNum} ఉత్పత్తి అప్‌డేట్` : t
        },
        heading: 'మీ ఆర్డర్‌లోని ఉత్పత్తి స్థితి నవీకరించబడింది',
        lead: (m, b) => {
          const prod = asString(m.product_name)
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return prod && orderNum && st
            ? `ఆర్డర్ ${orderNum} లోని ${prod} ఇప్పుడు "${localizeStatus(COPY_BY_LANGUAGE.te, st)}" స్థితిలో ఉంది.`
            : b
        },
      },
      order_cancelled: {
        badge: 'ఆర్డర్ రద్దు',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ఆర్డర్ ${orderNum} రద్దు చేయబడింది` : t
        },
        heading: 'మీ ఆర్డర్ రద్దు చేయబడింది',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `మీ ఆర్డర్ ${orderNum} రద్దు చేయబడింది మరియు స్టాక్ తిరిగి పునరుద్ధరించబడింది.`
            : b
        },
      },
      farmer_new_order: {
        badge: 'కొత్త రైతు ఆర్డర్',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `కొత్త FASALYA ఆర్డర్ వచ్చింది: ${orderNum}` : t
        },
        heading: 'మీ ఫారంకు కొత్త ఆర్డర్ వచ్చింది',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `మీ ఉత్పత్తులకు కొత్త ఆర్డర్ (${orderNum}) వచ్చింది. దయచేసి Farmer Hub లో ప్యాక్ చేసి పంపండి.`
            : b
        },
      },
      farmer_order_cancelled: {
        badge: 'ఆర్డర్ రద్దు చేయబడింది',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `ఆర్డర్ ${orderNum} కొనుగోలుదారుచే రద్దు చేయబడింది` : t
        },
        heading: 'మీ ఫారం ఆర్డర్ రద్దు చేయబడింది',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `ఆర్డర్ ${orderNum} డిస్పాచ్‌కు ముందే రద్దు చేయబడింది మరియు స్టాక్ పునరుద్ధరించబడింది.`
            : b
        },
      },
      farmer_verification_updated: {
        badge: 'ధృవీకరణ నిర్ణయం',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `FASALYA రైతు ధృవీకరణ అప్‌డేట్: ${farm}` : t
        },
        heading: 'మీ రైతు ధృవీకరణ స్థితి అప్‌డేట్',
        lead: (m, b) => {
          const farm = asString(m.farm_name)
          const st = asString(m.verification_status)
          if (farm && st === 'approved') {
            return `అభినందనలు! మీ "${farm}" ఫారం ధృవీకరించబడింది మరియు మీ ఉత్పత్తులు వినియోగదారులకు కనిపిస్తాయి.`
          }
          if (farm && st === 'rejected') {
            return `మీ "${farm}" ఫారం దరఖాస్తుకు మార్పులు అవసరం.`
          }
          return b
        },
      },
      farmer_registered: {
        badge: 'అడ్మిన్ హెచ్చరిక · రైతు',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `కొత్త రైతు ధృవీకరణ దరఖాస్తు: ${farm}` : t
        },
        heading: 'కొత్త రైతు నమోదు సమీక్షలో ఉంది',
        lead: (_m, b) => b,
      },
      bulk_inquiry_submitted: {
        badge: 'అడ్మిన్ హెచ్చరిక · బల్క్',
        subject: (m, t) => {
          const biz = asString(m.business_name)
          return biz ? `కొత్త బల్క్ సరఫరా విచారణ: ${biz}` : t
        },
        heading: 'కొత్త హోల్‌సేల్ / బల్క్ సరఫరా విచారణ',
        lead: (_m, b) => b,
      },
      contact_inquiry_submitted: {
        badge: 'అడ్మిన్ హెచ్చరిక · మద్దతు',
        subject: (m, t) => {
          const sender = asString(m.full_name)
          return sender ? `${sender} నుండి కొత్త సహాయ సందేశం` : t
        },
        heading: 'కొత్త సంప్రదింపు మరియు మద్దతు సందేశం',
        lead: (_m, b) => b,
      },
    },
  },
  hi: {
    tagline: 'किसानों से हर घर तक।',
    greeting: (name) => `नमस्ते ${name},`,
    greetingFallback: 'नमस्ते,',
    referenceLabel: 'सूचना संदर्भ',
    openDashboardCta: 'FASALYA खोलें',
    footerNote:
      'यह ईमेल आपको इसलिए भेजा गया है क्योंकि आपके FASALYA खाते में ईमेल सूचनाएँ सक्षम हैं। आप अपनी प्रोफ़ाइल सेटिंग्स में कभी भी सहमति अपडेट कर सकते हैं।',
    labels: {
      orderNumber: 'ऑर्डर संख्या',
      status: 'स्थिति',
      amount: 'कुल राशि',
      segment: 'श्रेणी',
      product: 'उत्पाद',
      farm: 'फ़ार्म',
      location: 'स्थान',
      business: 'व्यवसाय',
      dailyVolume: 'दैनिक मात्रा',
      inquiryType: 'विषय',
      sender: 'प्रेषक',
    },
    statuses: {
      confirmed: 'पुष्ट',
      packed: 'पैक किया गया',
      'out-for-delivery': 'डिलीवरी के लिए निकला',
      delivered: 'डिलीवर किया गया',
      cancelled: 'रद्द किया गया',
      approved: 'स्वीकृत',
      rejected: 'संशोधन आवश्यक',
      pending: 'समीक्षाधीन',
      new: 'नया',
      open: 'खुला',
    },
    events: {
      order_confirmed: {
        badge: 'ऑर्डर पुष्ट',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ऑर्डर ${orderNum} पुष्ट हो गया है` : t
        },
        heading: 'आपका ताज़ा फ़ार्म ऑर्डर पुष्ट हो गया है',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const amount = asCurrency(m.total_amount)
          return orderNum && amount
            ? `आपका FASALYA ऑर्डर ${orderNum} (${amount}) पुष्ट हो चुका है और स्थानीय किसानों को भेज दिया गया है।`
            : b
        },
      },
      order_status_updated: {
        badge: 'ऑर्डर अपडेट',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ऑर्डर ${orderNum} स्थिति अपडेट` : t
        },
        heading: 'आपके ऑर्डर की स्थिति अपडेट हो गई है',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return orderNum && st
            ? `आपका ऑर्डर ${orderNum} अब "${localizeStatus(COPY_BY_LANGUAGE.hi, st)}" स्थिति में है।`
            : b
        },
      },
      order_item_status_updated: {
        badge: 'उत्पाद अपडेट',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `ऑर्डर ${orderNum} के उत्पाद की स्थिति अपडेट` : t
        },
        heading: 'आपके ऑर्डर में उत्पाद स्थिति अपडेट हुई है',
        lead: (m, b) => {
          const prod = asString(m.product_name)
          const orderNum = asString(m.order_number)
          const st = asString(m.status)
          return prod && orderNum && st
            ? `ऑर्डर ${orderNum} में ${prod} अब "${localizeStatus(COPY_BY_LANGUAGE.hi, st)}" स्थिति में है।`
            : b
        },
      },
      order_cancelled: {
        badge: 'ऑर्डर रद्द',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `FASALYA ऑर्डर ${orderNum} रद्द कर दिया गया` : t
        },
        heading: 'आपका ऑर्डर रद्द कर दिया गया है',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `आपका ऑर्डर ${orderNum} रद्द कर दिया गया है और आरक्षित स्टॉक बहाल कर दिया गया है।`
            : b
        },
      },
      farmer_new_order: {
        badge: 'नया किसान ऑर्डर',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `नया FASALYA ऑर्डर प्राप्त हुआ: ${orderNum}` : t
        },
        heading: 'आपके फ़ार्म को नया ऑर्डर मिला है',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `आपके उत्पादों के लिए नया ऑर्डर (${orderNum}) आया है। कृपया Farmer Hub में पैक करके भेजें।`
            : b
        },
      },
      farmer_order_cancelled: {
        badge: 'खरीदार द्वारा ऑर्डर रद्द',
        subject: (m, t) => {
          const orderNum = asString(m.order_number)
          return orderNum ? `खरीदार ने ऑर्डर ${orderNum} रद्द किया` : t
        },
        heading: 'आपके फ़ार्म का एक ऑर्डर रद्द हो गया है',
        lead: (m, b) => {
          const orderNum = asString(m.order_number)
          return orderNum
            ? `ऑर्डर ${orderNum} प्रेषण से पहले रद्द कर दिया गया और आपका उत्पाद स्टॉक बहाल हो गया है।`
            : b
        },
      },
      farmer_verification_updated: {
        badge: 'सत्यापन निर्णय',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `FASALYA किसान सत्यापन अपडेट: ${farm}` : t
        },
        heading: 'आपके किसान सत्यापन पर अपडेट',
        lead: (m, b) => {
          const farm = asString(m.farm_name)
          const st = asString(m.verification_status)
          if (farm && st === 'approved') {
            return `बधाई हो! आपका "${farm}" फ़ार्म अब सत्यापित है और आपके सक्रिय उत्पाद ग्राहकों को दिखाई दे रहे हैं।`
          }
          if (farm && st === 'rejected') {
            return `आपके "${farm}" फ़ार्म आवेदन को लाइव होने से पहले सुधार की आवश्यकता है।`
          }
          return b
        },
      },
      farmer_registered: {
        badge: 'एडमिन सूचना · किसान',
        subject: (m, t) => {
          const farm = asString(m.farm_name)
          return farm ? `नया किसान सत्यापन आवेदन: ${farm}` : t
        },
        heading: 'नया किसान पंजीकरण समीक्षा के लिए लंबित है',
        lead: (_m, b) => b,
      },
      bulk_inquiry_submitted: {
        badge: 'एडमिन सूचना · थोक',
        subject: (m, t) => {
          const biz = asString(m.business_name)
          return biz ? `नया थोक आपूर्ति अनुरोध: ${biz}` : t
        },
        heading: 'नया थोक / बल्क आपूर्ति अनुरोध',
        lead: (_m, b) => b,
      },
      contact_inquiry_submitted: {
        badge: 'एडमिन सूचना · सहायता',
        subject: (m, t) => {
          const sender = asString(m.full_name)
          return sender ? `${sender} की ओर से नया सहायता संदेश` : t
        },
        heading: 'नया संपर्क एवं सहायता संदेश',
        lead: (_m, b) => b,
      },
    },
  },
}

function buildDetailRows(
  copy: LocalizedCopy,
  metadata: Record<string, unknown>,
): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = []

  const add = (label: string, value: string) => {
    if (value) {
      rows.push({ label, value })
    }
  }

  add(copy.labels.orderNumber, asString(metadata.order_number))

  const rawStatus =
    asString(metadata.status) || asString(metadata.verification_status)
  if (rawStatus) {
    add(copy.labels.status, localizeStatus(copy, rawStatus))
  }

  add(copy.labels.amount, asCurrency(metadata.total_amount))
  add(copy.labels.product, asString(metadata.product_name))
  add(copy.labels.farm, asString(metadata.farm_name))

  const location = [
    asString(metadata.city),
    asString(metadata.district),
    asString(metadata.state),
  ]
    .filter(Boolean)
    .join(', ')
  add(copy.labels.location, location)

  add(copy.labels.segment, asString(metadata.buyer_segment))
  add(copy.labels.business, asString(metadata.business_name))
  add(copy.labels.dailyVolume, asString(metadata.daily_volume))
  add(copy.labels.inquiryType, asString(metadata.inquiry_type))
  add(copy.labels.sender, asString(metadata.full_name))

  return rows
}

export function renderNotificationEmail(
  job: ClaimedEmailNotification,
  options: {
    recipientName?: string | null
    preferredLanguage?: string | null
    appBaseUrl?: string
  } = {},
): RenderedEmailContent {
  const language = normalizeLanguage(
    options.preferredLanguage ?? job.preferred_language,
  )
  const copy = COPY_BY_LANGUAGE[language]
  const metadata =
    job.metadata && typeof job.metadata === 'object' && !Array.isArray(job.metadata)
      ? job.metadata
      : {}

  const eventTemplate = copy.events[job.event_type]
  const recipientName = (options.recipientName ?? job.recipient_name ?? '').trim()
  const greetingText = recipientName
    ? copy.greeting(recipientName)
    : copy.greetingFallback

  const subject = (
    eventTemplate
      ? eventTemplate.subject(metadata, job.title)
      : job.title
  ).replace(/[\r\n]+/g, ' ').trim()

  const badgeText = eventTemplate ? eventTemplate.badge : 'FASALYA'
  const headingText = eventTemplate ? eventTemplate.heading : job.title
  const leadText = eventTemplate ? eventTemplate.lead(metadata, job.body) : job.body

  const detailRows = buildDetailRows(copy, metadata)
  const safeActionUrl = sanitizeActionUrl(options.appBaseUrl)

  const detailRowsHtml = detailRows.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:20px 0 0;border-collapse:collapse;background-color:#f6f8f6;border:1px solid #e4ebe6;border-radius:10px;">
        ${detailRows
          .map(
            (row, idx) => `<tr>
              <td style="padding:10px 14px;font-size:13px;line-height:1.4;color:#48584e;${idx > 0 ? 'border-top:1px solid #e4ebe6;' : ''}width:42%;">${escapeHtml(row.label)}</td>
              <td style="padding:10px 14px;font-size:13px;line-height:1.4;font-weight:600;color:#141f18;${idx > 0 ? 'border-top:1px solid #e4ebe6;' : ''}text-align:right;">${escapeHtml(row.value)}</td>
            </tr>`,
          )
          .join('')}
      </table>`
    : ''

  const actionHtml = safeActionUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 4px;">
        <tr>
          <td style="border-radius:8px;background-color:#135d33;">
            <a href="${escapeHtml(safeActionUrl)}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(copy.openDashboardCta)}</a>
          </td>
        </tr>
      </table>`
    : ''

  const html = `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f8f6;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#141f18;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f6f8f6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background-color:#ffffff;border:1px solid #e4ebe6;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background-color:#0f4c29;padding:22px 28px;">
              <div style="font-size:20px;font-weight:700;letter-spacing:0.04em;color:#ffffff;">FASALYA</div>
              <div style="margin-top:4px;font-size:12px;color:#d6eee0;">${escapeHtml(copy.tagline)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#e6f4ec;color:#135d33;font-size:12px;font-weight:600;">${escapeHtml(badgeText)}</div>
              <h1 style="margin:14px 0 12px;font-size:22px;line-height:1.3;font-weight:700;color:#141f18;">${escapeHtml(headingText)}</h1>
              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#141f18;">${escapeHtml(greetingText)}</p>
              <p style="margin:0;font-size:15px;line-height:1.6;color:#48584e;">${escapeHtml(leadText)}</p>
              ${detailRowsHtml}
              ${actionHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#f2f9f4;border-top:1px solid #e4ebe6;">
              <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#48584e;">${escapeHtml(copy.footerNote)}</p>
              <p style="margin:0;font-size:11px;line-height:1.4;color:#6e7f74;">${escapeHtml(copy.referenceLabel)}: ${escapeHtml(job.notification_id)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  const detailLines = detailRows.map((r) => `- ${r.label}: ${r.value}`).join('\n')
  const textParts = [
    `FASALYA — ${copy.tagline}`,
    '',
    `[${badgeText}] ${headingText}`,
    '',
    greetingText,
    leadText,
    detailLines ? `\n${detailLines}` : '',
    safeActionUrl ? `\n${copy.openDashboardCta}: ${safeActionUrl}` : '',
    '',
    copy.footerNote,
    `${copy.referenceLabel}: ${job.notification_id}`,
  ]
  const text = textParts.filter((part, idx, arr) => part !== '' || arr[idx - 1] !== '').join('\n')

  return {
    subject,
    html,
    text,
    language,
  }
}
