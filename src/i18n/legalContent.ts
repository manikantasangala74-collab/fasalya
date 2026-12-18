import type { LanguageCode } from '../types/marketplace.ts'

export type LegalDocKind = 'privacy' | 'terms' | 'refund'

export interface LegalBullet {
  label?: string
  text: string
}

export interface LegalSection {
  heading: string
  paragraphs?: string[]
  bullets?: LegalBullet[]
  ownerNote?: {
    label: string
    text: string
  }
}

export interface LegalDocumentData {
  sections: LegalSection[]
}

export const LEGAL_CONTENT: Record<
  LanguageCode,
  Record<LegalDocKind, LegalDocumentData>
> = {
  en: {
    privacy: {
      sections: [
        {
          heading: '1. Information Collected Through FASALYA',
          paragraphs: [
            'FASALYA collects only the information submitted through account registration, profile updates, delivery address forms, checkout, farmer onboarding, and inquiry forms:',
          ],
          bullets: [
            {
              label: 'Account Details',
              text: 'Full name, email address, phone number, account role (customer, restaurant, or retailer), optional business name, and city.',
            },
            {
              label: 'Delivery Addresses & Orders',
              text: 'Saved recipient name, phone number, street/address line, area, city, state, 6-digit PIN code, delivery notes, and Cash on Delivery (COD) order snapshots.',
            },
            {
              label: 'Farmer Onboarding & Produce Listings',
              text: 'Farmer name, farm name, district, state, primary crops, optional FPO member ID, product metadata, and uploaded product images (JPG, PNG, WEBP up to 5 MB).',
            },
            {
              label: 'Inquiries & Local Preferences',
              text: 'Bulk procurement inquiries, contact form submissions, and interface language preference (fasalya_selected_language stored in browser localStorage).',
            },
          ],
          ownerNote: {
            label: '[Owner Review Required: Data Controller Identity]',
            text: 'Add registered legal entity name, corporate registration details, physical registered office address, and designated Grievance / Privacy Officer contact details before public launch.',
          },
        },
        {
          heading: '2. How Data Is Used & Isolated',
          bullets: [
            {
              text: 'Account authentication and role claims (customer, restaurant, retailer, farmer, and server-managed admin) are enforced by database Row-Level Security (RLS) policies.',
            },
            {
              text: 'Only verified farmers appear publicly via public_farmer_profiles with public farm attributes; customer profiles, delivery addresses, orders, and notifications remain private to the signed-in owner (or involved farmer for their own order items).',
            },
            {
              text: 'No payment card, UPI PIN, or bank credentials are collected on FASALYA because checkout supports Cash on Delivery (COD) only.',
            },
          ],
        },
        {
          heading: '3. Email Notifications & Consent',
          paragraphs: [
            'In-app real-time notifications are provided for order, inquiry, and verification updates. Optional email notification consent defaults to OFF and can be switched on or off at any time in Profile Settings.',
          ],
          ownerNote: {
            label: '[Owner Review Required: Third-Party Processors & Retention]',
            text: 'Confirm active hosting, database, and transactional email subprocessors (when email dispatch is enabled in production), and define concrete retention durations and account/data deletion response timelines.',
          },
        },
      ],
    },
    terms: {
      sections: [
        {
          heading: '1. Platform Overview & Account Roles',
          paragraphs: [
            'FASALYA provides an agricultural marketplace connecting verified farmers and FPOs with household buyers, restaurants (HoReCa), and grocery retailers.',
          ],
          bullets: [
            {
              label: 'Households / Customers',
              text: 'Can browse verified produce listings and submit Cash on Delivery (COD) retail orders.',
            },
            {
              label: 'Restaurants & Retailers',
              text: 'Business wholesale pricing on eligible bulk lots (min_bulk_kg and above) requires administrator verification of the business account before wholesale checkout is permitted.',
            },
            {
              label: 'Farmers',
              text: 'Publishing live produce listings requires completing farmer onboarding and receiving administrator approval.',
            },
          ],
          ownerNote: {
            label: '[Owner Review Required: Contracting Party & Eligibility]',
            text: 'Specify the legal operator of FASALYA, minimum age requirement, and service territory / serviceable cities prior to public release.',
          },
        },
        {
          heading: '2. Pricing, Stock & Order Confirmation',
          bullets: [
            {
              text: 'Order totals, retail/wholesale tier eligibility, and available stock are validated authoritatively on the server at checkout in INR.',
            },
            {
              text: 'Orders can be placed only for active listings from verified farmers with sufficient remaining stock.',
            },
            {
              text: 'Shown delivery ETAs depend on hub and location selection and do not constitute a binding delivery-time warranty unless explicitly agreed by the operator.',
            },
          ],
          ownerNote: {
            label: '[Owner Review Required: Farmer & Buyer Obligations]',
            text: 'Review quality grading expectations, perishable dispatch SLA, intellectual property rules, acceptable use, and dispute resolution / governing law jurisdiction.',
          },
        },
      ],
    },
    refund: {
      sections: [
        {
          heading: '1. Cash on Delivery (COD) Payment Flow',
          bullets: [
            {
              text: 'FASALYA currently supports Cash on Delivery (COD) only in Indian Rupees (INR). No advance online card, wallet, or UPI payments are processed through the platform.',
            },
            {
              text: 'Order payment status starts as Pending and transitions to Paid when all non-cancelled items in the order are marked delivered.',
            },
          ],
        },
        {
          heading: '2. Pre-Packing Order Cancellation',
          bullets: [
            {
              text: 'Signed-in buyers may cancel an order directly from the Orders view only while the order status remains Confirmed (before items move to Packed, Out for Delivery, or Delivered).',
            },
            {
              text: 'Cancelling a confirmed order immediately restores product stock to the farmer listing and cancels associated items. Because COD payment is only collected at delivery, no online refund transaction is required.',
            },
          ],
        },
        {
          heading: '3. Post-Dispatch & Delivery Issues',
          paragraphs: [
            'Once a farmer marks an item as Packed or Out for Delivery, self-service cancellation in the application is disabled.',
          ],
          ownerNote: {
            label: '[Owner Review Required: Post-Delivery Refund & Return Rules]',
            text: 'Define the official policy for damaged, spoiled, missing, or refused perishable COD deliveries, inspection windows, credit/replacement rules, and support escalation handling via support@fasalya.in or helpline.',
          },
        },
      ],
    },
  },

  kn: {
    privacy: {
      sections: [
        {
          heading: '1. FASALYA ಮೂಲಕ ಸಂಗ್ರಹಿಸಲಾದ ಮಾಹಿತಿ',
          paragraphs: [
            'ಖಾತೆ ನೋಂದಣಿ, ಪ್ರೊಫೈಲ್ ನವೀಕರಣ, ವಿತರಣಾ ವಿಳಾಸ ಫಾರ್ಮ್‌ಗಳು, ಚೆಕ್‌ಔಟ್, ರೈತ ನೋಂದಣಿ ಮತ್ತು ವಿಚಾರಣೆ ಫಾರ್ಮ್‌ಗಳ ಮೂಲಕ ನೀವು ನೀಡುವ ಮಾಹಿತಿಯನ್ನು ಮಾತ್ರ FASALYA ಸಂಗ್ರಹಿಸುತ್ತದೆ:',
          ],
          bullets: [
            {
              label: 'ಖಾತೆ ವಿವರಗಳು',
              text: 'ಪೂರ್ಣ ಹೆಸರು, ಇಮೇಲ್ ವಿಳಾಸ, ಫೋನ್ ಸಂಖ್ಯೆ, ಖಾತೆ ಪಾತ್ರ (ಗ್ರಾಹಕ, ರೆಸ್ಟೋರೆಂಟ್ ಅಥವಾ ಚಿಲ್ಲರೆ ವ್ಯಾಪಾರಿ), ಐಚ್ಛಿಕ ವ್ಯಾಪಾರದ ಹೆಸರು ಮತ್ತು ನಗರ.',
            },
            {
              label: 'ವಿತರಣಾ ವಿಳಾಸಗಳು ಮತ್ತು ಆರ್ಡರ್‌ಗಳು',
              text: 'ಉಳಿಸಿದ ಸ್ವೀಕರಿಸುವವರ ಹೆಸರು, ಫೋನ್ ಸಂಖ್ಯೆ, ಬೀದಿ/ವಿಳಾಸ ಸಾಲು, ಪ್ರದೇಶ, ನಗರ, ರಾಜ್ಯ, 6-ಅಂಕಿಯ ಪಿನ್ ಕೋಡ್, ವಿತರಣಾ ಟಿಪ್ಪಣಿಗಳು ಮತ್ತು ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ (COD) ಆರ್ಡರ್ ವಿವರಗಳು.',
            },
            {
              label: 'ರೈತ ನೋಂದಣಿ ಮತ್ತು ಬೆಳೆ ಪಟ್ಟಿಗಳು',
              text: 'ರೈತರ ಹೆಸರು, ತೋಟದ ಹೆಸರು, ಜಿಲ್ಲೆ, ರಾಜ್ಯ, ಪ್ರಮುಖ ಬೆಳೆಗಳು, ಐಚ್ಛಿಕ FPO ಸದಸ್ಯರ ಐಡಿ, ಉತ್ಪನ್ನ ವಿವರಗಳು ಮತ್ತು ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ ಉತ್ಪನ್ನ ಚಿತ್ರಗಳು (5 MB ವರೆಗೆ JPG, PNG, WEBP).',
            },
            {
              label: 'ವಿಚಾರಣೆಗಳು ಮತ್ತು ಸ್ಥಳೀಯ ಆದ್ಯತೆಗಳು',
              text: 'ಬೃಹತ್ ಖರೀದಿ ವಿಚಾರಣೆಗಳು, ಸಂಪರ್ಕ ಫಾರ್ಮ್ ಸಲ್ಲಿಕೆಗಳು ಮತ್ತು ಬ್ರೌಸರ್ localStorage ನಲ್ಲಿ ಉಳಿಸಿದ ಭಾಷಾ ಆದ್ಯತೆ (fasalya_selected_language).',
            },
          ],
          ownerNote: {
            label: '[ಮಾಲೀಕರ ಪರಿಶೀಲನೆ ಅಗತ್ಯ: ಡೇಟಾ ನಿಯಂತ್ರಕರ ಗುರುತು]',
            text: 'ಸಾರ್ವಜನಿಕ ಬಿಡುಗಡೆಗೆ ಮೊದಲು ನೋಂದಾಯಿತ ಕಾನೂನು ಸಂಸ್ಥೆಯ ಹೆಸರು, ನೋಂದಣಿ ವಿವರಗಳು, ಕಚೇರಿ ವಿಳಾಸ ಮತ್ತು ದೂರು/ಗೌಪ್ಯತಾ ಅಧಿಕಾರಿಯ ಸಂಪರ್ಕ ವಿವರಗಳನ್ನು ಸೇರಿಸಿ.',
          },
        },
        {
          heading: '2. ಡೇಟಾ ಬಳಕೆ ಮತ್ತು ಸುರಕ್ಷತಾ ಪ್ರತ್ಯೇಕತೆ',
          bullets: [
            {
              text: 'ಖಾತೆ ದೃಢೀಕರಣ ಮತ್ತು ಪಾತ್ರ ನಿಯಮಗಳನ್ನು (customer, restaurant, retailer, farmer, ಮತ್ತು ಸರ್ವರ್-ನಿರ್ವಹಿತ admin) ಡೇಟಾಬೇಸ್ Row-Level Security (RLS) ನೀತಿಗಳ ಮೂಲಕ ಜಾರಿಗೊಳಿಸಲಾಗುತ್ತದೆ.',
            },
            {
              text: 'ಪರಿಶೀಲಿಸಿದ ರೈತರ ಸಾರ್ವಜನಿಕ ಕೃಷಿ ವಿವರಗಳು ಮಾತ್ರ public_farmer_profiles ಮೂಲಕ ಗೋಚರಿಸುತ್ತವೆ; ಗ್ರಾಹಕ ಪ್ರೊಫೈಲ್, ವಿಳಾಸ, ಆರ್ಡರ್ ಮತ್ತು ಅಧಿಸೂಚನೆಗಳು ಖಾತೆದಾರರಿಗೆ ಮಾತ್ರ ಖಾಸಗಿಯಾಗಿರುತ್ತವೆ.',
            },
            {
              text: 'ಚೆಕ್‌ಔಟ್ ಕೇವಲ ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ (COD) ಆಗಿರುವುದರಿಂದ ಯಾವುದೇ ಕಾರ್ಡ್, UPI PIN ಅಥವಾ ಬ್ಯಾಂಕ್ ವಿವರಗಳನ್ನು ಸಂಗ್ರಹಿಸಲಾಗುವುದಿಲ್ಲ.',
            },
          ],
        },
        {
          heading: '3. ಇಮೇಲ್ ಅಧಿಸೂಚನೆಗಳು ಮತ್ತು ಸಮ್ಮತಿ',
          paragraphs: [
            'ಆರ್ಡರ್, ವಿಚಾರಣೆ ಮತ್ತು ಪರಿಶೀಲನೆ ನವೀಕರಣಗಳಿಗಾಗಿ ಆ್ಯಪ್‌ನಲ್ಲಿ ನೇರ ಅಧಿಸೂಚನೆಗಳನ್ನು ನೀಡಲಾಗುತ್ತದೆ. ಐಚ್ಛಿಕ ಇಮೇಲ್ ಅಧಿಸೂಚನೆ ಸಮ್ಮತಿಯು ಪೂರ್ವನಿಯೋಜಿತವಾಗಿ OFF ಆಗಿರುತ್ತದೆ ಮತ್ತು ಪ್ರೊಫೈಲ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಯಾವಾಗ ಬೇಕಾದರೂ ಬದಲಾಯಿಸಬಹುದು.',
          ],
          ownerNote: {
            label: '[ಮಾಲೀಕರ ಪರಿಶೀಲನೆ ಅಗತ್ಯ: ಮೂರನೇ ವ್ಯಕ್ತಿಯ ಸೇವೆಗಳು ಮತ್ತು ಡೇಟಾ ಸಂಗ್ರಹ ಅವಧಿ]',
            text: 'ಪ್ರೊಡಕ್ಷನ್‌ನಲ್ಲಿ ಸಕ್ರಿಯ ಹೋಸ್ಟಿಂಗ್, ಡೇಟಾಬೇಸ್ ಮತ್ತು ಇಮೇಲ್ ಸೇವಾದಾರರನ್ನು ದೃಢೀಕರಿಸಿ ಹಾಗೂ ಡೇಟಾ ಸಂಗ್ರಹ ಅವಧಿ ಮತ್ತು ಖಾತೆ ಅಳಿಸುವಿಕೆ ಸಮಯಮಿತಿಯನ್ನು ನಿಗದಿಪಡಿಸಿ.',
          },
        },
      ],
    },
    terms: {
      sections: [
        {
          heading: '1. ವೇದಿಕೆಯ ಪರಿಚಯ ಮತ್ತು ಖಾತೆ ಪಾತ್ರಗಳು',
          paragraphs: [
            'FASALYA ಪರಿಶೀಲಿಸಿದ ರೈತರು ಮತ್ತು FPO ಗಳನ್ನು ಮನೆ ಗ್ರಾಹಕರು, ರೆಸ್ಟೋರೆಂಟ್‌ಗಳು (HoReCa) ಮತ್ತು ಕಿರಾಣಿ ವ್ಯಾಪಾರಿಗಳೊಂದಿಗೆ ಸಂಪರ್ಕಿಸುವ ಕೃಷಿ ಮಾರುಕಟ್ಟೆ ವೇದಿಕೆಯಾಗಿದೆ.',
          ],
          bullets: [
            {
              label: 'ಮನೆ ಗ್ರಾಹಕರು',
              text: 'ಪರಿಶೀಲಿಸಿದ ಉತ್ಪನ್ನ ಪಟ್ಟಿಗಳನ್ನು ವೀಕ್ಷಿಸಿ ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ (COD) ಚಿಲ್ಲರೆ ಆರ್ಡರ್‌ಗಳನ್ನು ನೀಡಬಹುದು.',
            },
            {
              label: 'ರೆಸ್ಟೋರೆಂಟ್‌ಗಳು ಮತ್ತು ಚಿಲ್ಲರೆ ವ್ಯಾಪಾರಿಗಳು',
              text: 'ಬೃಹತ್ ಲಾಟ್‌ಗಳ ಸಗಟು ಬೆಲೆಯನ್ನು ಪಡೆಯಲು ನಿರ್ವಾಹಕರಿಂದ ವ್ಯಾಪಾರ ಖಾತೆ ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ.',
            },
            {
              label: 'ರೈತರು',
              text: 'ನೇರ ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ ಉತ್ಪನ್ನಗಳನ್ನು ಪ್ರಕಟಿಸಲು ರೈತ ನೋಂದಣಿ ಮತ್ತು ನಿರ್ವಾಹಕರ ಅನುಮೋದನೆ ಅಗತ್ಯವಿದೆ.',
            },
          ],
          ownerNote: {
            label: '[ಮಾಲೀಕರ ಪರಿಶೀಲನೆ ಅಗತ್ಯ: ನಿರ್ವಾಹಕ ಸಂಸ್ಥೆ ಮತ್ತು ಅರ್ಹತೆ]',
            text: 'ಸಾರ್ವಜನಿಕ ಬಿಡುಗಡೆಗೆ ಮೊದಲು ಕಾನೂನುಬದ್ಧ ಸಂಸ್ಥೆಯ ಹೆಸರು, ಕನಿಷ್ಠ ವಯಸ್ಸಿನ ನಿಯಮ ಮತ್ತು ಸೇವಾ ಪ್ರದೇಶಗಳನ್ನು ನಿರ್ದಿಷ್ಟಪಡಿಸಿ.',
          },
        },
        {
          heading: '2. ಬೆಲೆ, ಸ್ಟಾಕ್ ಮತ್ತು ಆರ್ಡರ್ ದೃಢೀಕರಣ',
          bullets: [
            {
              text: 'ಆರ್ಡರ್ ಮೊತ್ತ, ಚಿಲ್ಲರೆ/ಸಗಟು ಅರ್ಹತೆ ಮತ್ತು ಲಭ್ಯವಿರುವ ಸ್ಟಾಕ್ ಅನ್ನು ಚೆಕ್‌ಔಟ್ ಸಮಯದಲ್ಲಿ INR ನಲ್ಲಿ ಸರ್ವರ್‌ನಿಂದ ದೃಢೀಕರಿಸಲಾಗುತ್ತದೆ.',
            },
            {
              text: 'ಸಾಕಷ್ಟು ಸ್ಟಾಕ್ ಇರುವ ಪರಿಶೀಲಿಸಿದ ರೈತರ ಸಕ್ರಿಯ ಪಟ್ಟಿಗಳಿಗೆ ಮಾತ್ರ ಆರ್ಡರ್ ಮಾಡಬಹುದು.',
            },
            {
              text: 'ತೋರಿಸಿದ ವಿತರಣಾ ETA ಸಮಯವು ಹಬ್ ಮತ್ತು ಸ್ಥಳ ಆಯ್ಕೆಯ ಮೇಲೆ ಅವಲಂಬಿತವಾಗಿರುತ್ತದೆ ಮತ್ತು ಪ್ರತ್ಯೇಕವಾಗಿ ಒಪ್ಪದ ಹೊರತು ಖಾತರಿಯಲ್ಲ.',
            },
          ],
          ownerNote: {
            label: '[ಮಾಲೀಕರ ಪರಿಶೀಲನೆ ಅಗತ್ಯ: ರೈತ ಮತ್ತು ಖರೀದಿದಾರರ ಜವಾಬ್ದಾರಿಗಳು]',
            text: 'ಗುಣಮಟ್ಟದ ಶ್ರೇಣೀಕರಣ, ಬೇಗ ಕೆಡುವ ಬೆಳೆ ವಿತರಣಾ ನಿಯಮಗಳು, ಬೌದ್ಧಿಕ ಆಸ್ತಿ ಮತ್ತು ಕಾನೂನು ವ್ಯಾಪ್ತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ.',
          },
        },
      ],
    },
    refund: {
      sections: [
        {
          heading: '1. ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ (COD) ಪಾವತಿ ವಿಧಾನ',
          bullets: [
            {
              text: 'FASALYA ಪ್ರಸ್ತುತ ಭಾರತೀಯ ರೂಪಾಯಿ (INR) ನಲ್ಲಿ ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ (COD) ಮಾತ್ರ ಬೆಂಬಲಿಸುತ್ತದೆ. ಆನ್‌ಲೈನ್ ಕಾರ್ಡ್ ಅಥವಾ UPI ಪಾವತಿಗಳನ್ನು ಸಂಗ್ರಹಿಸಲಾಗುವುದಿಲ್ಲ.',
            },
            {
              text: 'ಆರ್ಡರ್ ಪಾವತಿ ಸ್ಥಿತಿಯು Pending ಆಗಿ ಪ್ರಾರಂಭವಾಗುತ್ತದೆ ಮತ್ತು ರದ್ದಾಗದ ಎಲ್ಲಾ ವಸ್ತುಗಳು ವಿತರಣೆಯಾದಾಗ Paid ಆಗಿ ನವೀಕರಿಸಲ್ಪಡುತ್ತದೆ.',
            },
          ],
        },
        {
          heading: '2. ಪ್ಯಾಕಿಂಗ್‌ಗೆ ಮುನ್ನ ಆರ್ಡರ್ ರದ್ದತಿ',
          bullets: [
            {
              text: 'ಸೈನ್ ಇನ್ ಆದ ಖರೀದಿದಾರರು ಆರ್ಡರ್ ಸ್ಥಿತಿಯು Confirmed ಇರುವವರೆಗೆ ಮಾತ್ರ (Packed ಅಥವಾ Out for Delivery ಆಗುವ ಮುನ್ನ) Orders ವಿಭಾಗದಿಂದ ನೇರವಾಗಿ ರದ್ದುಗೊಳಿಸಬಹುದು.',
            },
            {
              text: 'Confirmed ಆರ್ಡರ್ ರದ್ದುಗೊಂಡಾಗ ಉತ್ಪನ್ನದ ಸ್ಟಾಕ್ ತಕ್ಷಣ ರೈತರ ಪಟ್ಟಿಗೆ ಮರಳುತ್ತದೆ. ವಿತರಣೆಯ ಸಮಯದಲ್ಲಿ ಮಾತ್ರ COD ಪಾವತಿ ಇರುವುದರಿಂದ ಆನ್‌ಲೈನ್ ಮರುಪಾವತಿ ಅಗತ್ಯವಿರುವುದಿಲ್ಲ.',
            },
          ],
        },
        {
          heading: '3. ರವಾನೆಯ ನಂತರದ ಮತ್ತು ವಿತರಣಾ ಸಮಸ್ಯೆಗಳು',
          paragraphs: [
            'ರೈತರು ಉತ್ಪನ್ನವನ್ನು Packed ಅಥವಾ Out for Delivery ಎಂದು ಗುರುತಿಸಿದ ನಂತರ ಆ್ಯಪ್‌ನಲ್ಲಿ ಸ್ವಯಂ-ರದ್ದತಿ ನಿಷ್ಕ್ರಿಯಗೊಳ್ಳುತ್ತದೆ.',
          ],
          ownerNote: {
            label: '[ಮಾಲೀಕರ ಪರಿಶೀಲನೆ ಅಗತ್ಯ: ವಿತರಣಾ ನಂತರದ ಮರುಪಾವತಿ ಮತ್ತು ವಾಪಸಾತಿ ನಿಯಮಗಳು]',
            text: 'ಹಾನಿಗೊಳಗಾದ, ಕೆಟ್ಟ ಅಥವಾ ಕಡಿಮೆಯಾದ COD ತರಕಾರಿ/ಹಣ್ಣುಗಳಿಗೆ ತಪಾಸಣಾ ಸಮಯ, ಬದಲಿ/ಮರುಪಾವತಿ ಪ್ರಕ್ರಿಯೆ ಮತ್ತು support@fasalya.in ಸಹಾಯವಾಣಿ ನಿಯಮಗಳನ್ನು ವ್ಯಾಖ್ಯಾನಿಸಿ.',
          },
        },
      ],
    },
  },

  te: {
    privacy: {
      sections: [
        {
          heading: '1. FASALYA ద్వారా సేకరించే సమాచారం',
          paragraphs: [
            'ఖాతా నమోదు, ప్రొఫైల్ మార్పులు, డెలివరీ చిరునామా ఫారాలు, చెక్అవుట్, రైతు నమోదు మరియు విచారణ ఫారాల ద్వారా మీరు సమర్పించే వివరాలను మాత్రమే FASALYA సేకరిస్తుంది:',
          ],
          bullets: [
            {
              label: 'ఖాతా వివరాలు',
              text: 'పూర్తి పేరు, ఇమెయిల్ చిరునామా, ఫోన్ నంబర్, ఖాతా పాత్ర (కస్టమర్, రెస్టారెంట్ లేదా రిటైలర్), ఐచ్ఛిక వ్యాపార పేరు మరియు నగరం.',
            },
            {
              label: 'డెలివరీ చిరునామాలు & ఆర్డర్లు',
              text: 'సేవ్ చేసిన గ్రహీత పేరు, ఫోన్ నంబర్, చిరునామా లైన్, ప్రాంతం, నగరం, రాష్ట్రం, 6-అంకెల పిన్ కోడ్, డెలివరీ సూచనలు మరియు క్యాష్ ఆన్ డెలివరీ (COD) ఆర్డర్ వివరాలు.',
            },
            {
              label: 'రైతు నమోదు & ఉత్పత్తి జాబితాలు',
              text: 'రైతు పేరు, పొలం పేరు, జిల్లా, రాష్ట్రం, ప్రధాన పంటలు, ఐచ్ఛిక FPO సభ్యుల ID, ఉత్పత్తి వివరాలు మరియు అప్‌లోడ్ చేసిన చిత్రాలు (5 MB వరకు JPG, PNG, WEBP).',
            },
            {
              label: 'విచారణలు & స్థానిక ప్రాధాన్యతలు',
              text: 'బల్క్ కొనుగోలు విచారణలు, సంప్రదింపు ఫారాలు మరియు బ్రౌజర్ localStorage లో నిల్వ చేయబడిన భాషా ప్రాధాన్యత (fasalya_selected_language).',
            },
          ],
          ownerNote: {
            label: '[యజమాని సమీక్ష అవసరం: డేటా నియంత్రణ సంస్థ వివరాలు]',
            text: 'పబ్లిక్ విడుదలకు ముందు నమోదిత సంస్థ పేరు, రిజిస్ట్రేషన్ వివరాలు, కార్యాలయ చిరునామా మరియు గ్రీవెన్స్/గోప్యతా అధికారి సంప్రదింపు వివరాలను జతచేయండి.',
          },
        },
        {
          heading: '2. డేటా వినియోగం & భద్రతా విభజన',
          bullets: [
            {
              text: 'ఖాతా ధృవీకరణ మరియు పాత్ర నియమాలు (customer, restaurant, retailer, farmer, సర్వర్-నిర్వహించే admin) డేటాబేస్ Row-Level Security (RLS) ద్వారా అమలవుతాయి.',
            },
            {
              text: 'ధృవీకరించబడిన రైతుల పబ్లిక్ వివరాలు మాత్రమే public_farmer_profiles ద్వారా కనిపిస్తాయి; కస్టమర్ ప్రొఫైల్స్, చిరునామాలు, ఆర్డర్లు మరియు నోటిఫికేషన్‌లు ఖాతా యజమానికి మాత్రమే గోప్యంగా ఉంటాయి.',
            },
            {
              text: 'చెక్అవుట్ క్యాష్ ఆన్ డెలివరీ (COD) మాత్రమే కావడంతో కార్డ్, UPI PIN లేదా బ్యాంక్ వివరాలు సేకరించబడవు.',
            },
          ],
        },
        {
          heading: '3. ఇమెయిల్ నోటిఫికేషన్‌లు & సమ్మతి',
          paragraphs: [
            'ఆర్డర్లు, విచారణలు మరియు ధృవీకరణ అప్‌డేట్‌ల కోసం యాప్‌లో రియల్-టైమ్ నోటిఫికేషన్‌లు అందుతాయి. ఐచ్ఛిక ఇమెయిల్ నోటిఫికేషన్ సమ్మతి ప్రారంభంలో OFF లో ఉంటుంది మరియు ప్రొఫైల్ సెట్టింగ్‌లలో ఎప్పుడైనా మార్చుకోవచ్చు.',
          ],
          ownerNote: {
            label: '[యజమాని సమీక్ష అవసరం: మూడవ పక్ష సేవలు & డేటా నిల్వ కాలం]',
            text: 'ప్రొడక్షన్ హోస్టింగ్, డేటాబేస్ మరియు ఇమెయిల్ ప్రొవైడర్లను నిర్ధారించి, డేటా నిల్వ కాలపరిమితి మరియు ఖాతా తొలగింపు నియమాలను పేర్కొనండి.',
          },
        },
      ],
    },
    terms: {
      sections: [
        {
          heading: '1. ప్లాట్‌ఫారమ్ అవలోకనం & ఖాతా పాత్రలు',
          paragraphs: [
            'FASALYA ధృవీకరించబడిన రైతులు మరియు FPO లను గృహ వినియోగదారులు, రెస్టారెంట్లు (HoReCa) మరియు కిరాణా రిటైలర్లతో కలిపే వ్యవసాయ మార్కెట్‌ప్లేస్.',
          ],
          bullets: [
            {
              label: 'గృహ వినియోగదారులు',
              text: 'ధృవీకరించబడిన ఉత్పత్తులను చూసి క్యాష్ ఆన్ డెలివరీ (COD) రిటైల్ ఆర్డర్లు చేయవచ్చు.',
            },
            {
              label: 'రెస్టారెంట్లు & రిటైలర్లు',
              text: 'అర్హమైన బల్క్ లాట్లపై హోల్‌సేల్ ధర పొందడానికి అడ్మిన్ వ్యాపార ఖాతాను ధృవీకరించడం తప్పనిసరి.',
            },
            {
              label: 'రైతులు',
              text: 'లైవ్ ఉత్పత్తులను ప్రచురించడానికి రైతు నమోదు పూర్తి చేసి అడ్మిన్ ఆమోదం పొందాలి.',
            },
          ],
          ownerNote: {
            label: '[యజమాని సమీక్ష అవసరం: చట్టపరమైన సంస్థ & అర్హత]',
            text: 'పబ్లిక్ విడుదలకు ముందు FASALYA ను నిర్వహించే చట్టపరమైన సంస్థ, కనీస వయస్సు మరియు సేవా నగరాలను స్పష్టంగా పేర్కొనండి.',
          },
        },
        {
          heading: '2. ధర, స్టాక్ & ఆర్డర్ నిర్ధారణ',
          bullets: [
            {
              text: 'ఆర్డర్ మొత్తాలు, రిటైల్/హోల్‌సేల్ అర్హత మరియు అందుబాటులో ఉన్న స్టాక్ చెక్అవుట్ వద్ద INR లో సర్వర్ ద్వారా ధృవీకరించబడతాయి.',
            },
            {
              text: 'సరిపడా స్టాక్ ఉన్న ధృవీకరించబడిన రైతుల యాక్టివ్ జాబితాలకు మాత్రమే ఆర్డర్లు చేయగలరు.',
            },
            {
              text: 'చూపిన డెలివరీ ETA లు హబ్ మరియు ప్రాంతంపై ఆధారపడి ఉంటాయి; ఇవి కచ్చితమైన డెలివరీ హామీ కాదు.',
            },
          ],
          ownerNote: {
            label: '[యజమాని సమీక్ష అవసరం: రైతు & కొనుగోలుదారు బాధ్యతలు]',
            text: 'నాణ్యత గ్రేడింగ్, త్వరగా పాడయ్యే పంటల డిస్పాచ్ SLA, మేధో సంపత్తి మరియు వివాద పరిష్కార చట్ట పరిధిని సమీక్షించండి.',
          },
        },
      ],
    },
    refund: {
      sections: [
        {
          heading: '1. క్యాష్ ఆన్ డెలివరీ (COD) చెల్లింపు విధానం',
          bullets: [
            {
              text: 'FASALYA ప్రస్తుతం భారత రూపాయలలో (INR) క్యాష్ ఆన్ డెలివరీ (COD) మాత్రమే అందిస్తోంది. ఆన్‌లైన్ కార్డ్ లేదా UPI చెల్లింపులు ప్రాసెస్ చేయబడవు.',
            },
            {
              text: 'చెల్లింపు స్థితి Pending గా ప్రారంభమై, రద్దు కాని అన్ని వస్తువులు డెలివరీ అయినప్పుడు Paid గా మారుతుంది.',
            },
          ],
        },
        {
          heading: '2. ప్యాకింగ్‌కు ముందు ఆర్డర్ రద్దు',
          bullets: [
            {
              text: 'సైన్ ఇన్ అయిన కొనుగోలుదారులు ఆర్డర్ Confirmed స్థితిలో ఉన్నప్పుడే (Packed లేదా Out for Delivery కి వెళ్లకముందే) Orders పేజీ నుండి రద్దు చేసుకోవచ్చు.',
            },
            {
              text: 'Confirmed ఆర్డర్ రద్దు చేసిన వెంటనే ఉత్పత్తి స్టాక్ తిరిగి రైతు జాబితాలోకి చేరుతుంది. COD చెల్లింపు డెలివరీ వద్దే కాబట్టి ఆన్‌లైన్ రీఫండ్ అవసరం ఉండదు.',
            },
          ],
        },
        {
          heading: '3. డిస్పాచ్ తర్వాత & డెలివరీ సమస్యలు',
          paragraphs: [
            'రైతు ఒక వస్తువును Packed లేదా Out for Delivery గా గుర్తించిన తర్వాత యాప్‌లో స్వయంగా రద్దు చేసే అవకాశం నిలిపివేయబడుతుంది.',
          ],
          ownerNote: {
            label: '[యజమాని సమీక్ష అవసరం: డెలివరీ తర్వాత రీఫండ్ & రిటర్న్ నియమాలు]',
            text: 'దెబ్బతిన్న, చెడిపోయిన లేదా తక్కువగా వచ్చిన COD పంటలకు తనిఖీ సమయం, రీప్లేస్‌మెంట్/రీఫండ్ నియమాలు మరియు support@fasalya.in ద్వారా సహాయ ప్రక్రియను నిర్వచించండి.',
          },
        },
      ],
    },
  },

  hi: {
    privacy: {
      sections: [
        {
          heading: '1. FASALYA के माध्यम से एकत्र की गई जानकारी',
          paragraphs: [
            'FASALYA केवल खाता पंजीकरण, प्रोफ़ाइल अपडेट, डिलीवरी पता फ़ॉर्म, चेकआउट, किसान ऑनबोर्डिंग और पूछताछ फ़ॉर्म के ज़रिए आपके द्वारा सबमिट की गई जानकारी एकत्र करता है:',
          ],
          bullets: [
            {
              label: 'खाता विवरण',
              text: 'पूरा नाम, ईमेल पता, फ़ोन नंबर, खाता भूमिका (ग्राहक, रेस्तरां या रिटेलर), वैकल्पिक व्यवसाय का नाम और शहर।',
            },
            {
              label: 'डिलीवरी पते और ऑर्डर',
              text: 'सहेजे गए प्राप्तकर्ता का नाम, फ़ोन नंबर, पता, क्षेत्र, शहर, राज्य, 6-अंकीय पिन कोड, डिलीवरी नोट्स और कैश ऑन डिलीवरी (COD) ऑर्डर विवरण।',
            },
            {
              label: 'किसान ऑनबोर्डिंग और उत्पाद सूचियाँ',
              text: 'किसान का नाम, फार्म का नाम, जिला, राज्य, मुख्य फसलें, वैकल्पिक FPO सदस्य ID, उत्पाद विवरण और अपलोड की गई उत्पाद छवियाँ (5 MB तक JPG, PNG, WEBP)।',
            },
            {
              label: 'पूछताछ और स्थानीय प्राथमिकताएँ',
              text: 'थोक खरीद पूछताछ, संपर्क फ़ॉर्म सबमिशन और ब्राउज़र localStorage में सहेजी गई भाषा प्राथमिकता (fasalya_selected_language)।',
            },
          ],
          ownerNote: {
            label: '[मालिक समीक्षा आवश्यक: डेटा नियंत्रक पहचान]',
            text: 'सार्वजनिक लॉन्च से पहले पंजीकृत कानूनी संस्था का नाम, पंजीकरण विवरण, कार्यालय का पता और नामित शिकायत / गोपनीयता अधिकारी का संपर्क विवरण जोड़ें।',
          },
        },
        {
          heading: '2. डेटा उपयोग और सुरक्षा अलगाव',
          bullets: [
            {
              text: 'खाता प्रमाणीकरण और भूमिका नियम (customer, restaurant, retailer, farmer, और सर्वर-प्रबंधित admin) डेटाबेस Row-Level Security (RLS) नीतियों द्वारा लागू किए जाते हैं।',
            },
            {
              text: 'केवल सत्यापित किसानों के सार्वजनिक विवरण public_farmer_profiles के माध्यम से दिखाई देते हैं; ग्राहक प्रोफ़ाइल, पते, ऑर्डर और सूचनाएँ खाता स्वामी के लिए निजी रहती हैं।',
            },
            {
              text: 'चेकआउट केवल कैश ऑन डिलीवरी (COD) का समर्थन करता है, इसलिए कोई भुगतान कार्ड, UPI PIN या बैंक विवरण एकत्र नहीं किया जाता है।',
            },
          ],
        },
        {
          heading: '3. ईमेल सूचनाएँ और सहमति',
          paragraphs: [
            'ऑर्डर, पूछताछ और सत्यापन अपडेट के लिए इन-ऐप रीयल-टाइम सूचनाएँ दी जाती हैं। वैकल्पिक ईमेल सूचना सहमति डिफ़ॉल्ट रूप से OFF रहती है और इसे प्रोफ़ाइल सेटिंग्स में कभी भी बदला जा सकता है।',
          ],
          ownerNote: {
            label: '[मालिक समीक्षा आवश्यक: तृतीय-पक्ष प्रदाता और डेटा अवधि]',
            text: 'प्रोडक्शन में सक्रिय होस्टिंग, डेटाबेस और ईमेल सेवा प्रदाताओं की पुष्टि करें और डेटा रखने की अवधि व खाता हटाने की समय-सीमा तय करें।',
          },
        },
      ],
    },
    terms: {
      sections: [
        {
          heading: '1. प्लेटफ़ॉर्म परिचय और खाता भूमिकाएँ',
          paragraphs: [
            'FASALYA सत्यापित किसानों और FPO को घरेलू खरीदारों, रेस्तरां (HoReCa) और किराना रिटेलर्स से जोड़ने वाला कृषि मार्केटप्लेस है।',
          ],
          bullets: [
            {
              label: 'घरेलू ग्राहक',
              text: 'सत्यापित उत्पाद सूचियाँ देख सकते हैं और कैश ऑन डिलीवरी (COD) खुदरा ऑर्डर दे सकते हैं।',
            },
            {
              label: 'रेस्तरां और रिटेलर',
              text: 'पात्र थोक लॉट पर होलसेल मूल्य अनलॉक करने के लिए व्यवस्थापक द्वारा व्यवसाय खाते का सत्यापन आवश्यक है।',
            },
            {
              label: 'किसान',
              text: 'लाइव उत्पाद सूचियाँ प्रकाशित करने के लिए किसान ऑनबोर्डिंग पूरी करना और व्यवस्थापक अनुमोदन प्राप्त करना आवश्यक है।',
            },
          ],
          ownerNote: {
            label: '[मालिक समीक्षा आवश्यक: अनुबंध पक्ष और पात्रता]',
            text: 'सार्वजनिक रिलीज़ से पहले FASALYA संचालित करने वाली कानूनी संस्था, न्यूनतम आयु और सेवा क्षेत्र / शहर स्पष्ट करें।',
          },
        },
        {
          heading: '2. मूल्य, स्टॉक और ऑर्डर पुष्टि',
          bullets: [
            {
              text: 'ऑर्डर की कुल राशि, खुदरा/थोक पात्रता और उपलब्ध स्टॉक चेकआउट के समय INR में सर्वर द्वारा सत्यापित किए जाते हैं।',
            },
            {
              text: 'केवल पर्याप्त स्टॉक वाले सत्यापित किसानों की सक्रिय सूचियों के लिए ही ऑर्डर दिए जा सकते हैं।',
            },
            {
              text: 'दिखाए गए डिलीवरी ETA हब और स्थान चयन पर निर्भर करते हैं और स्पष्ट समझौते के बिना डिलीवरी-समय की गारंटी नहीं हैं।',
            },
          ],
          ownerNote: {
            label: '[मालिक समीक्षा आवश्यक: किसान और खरीदार दायित्व]',
            text: 'गुणवत्ता ग्रेडिंग, शीघ्र खराब होने वाले उत्पादों की डिस्पैच SLA, बौद्धिक संपदा और विवाद समाधान / लागू कानून अधिकार क्षेत्र की समीक्षा करें।',
          },
        },
      ],
    },
    refund: {
      sections: [
        {
          heading: '1. कैश ऑन डिलीवरी (COD) भुगतान प्रक्रिया',
          bullets: [
            {
              text: 'FASALYA वर्तमान में केवल भारतीय रुपये (INR) में कैश ऑन डिलीवरी (COD) का समर्थन करता है। प्लेटफ़ॉर्म पर कोई ऑनलाइन कार्ड या UPI भुगतान संसाधित नहीं किया जाता।',
            },
            {
              text: 'ऑर्डर भुगतान स्थिति Pending के रूप में शुरू होती है और सभी गैर-रद्द आइटम डिलीवर होने पर Paid में बदल जाती है।',
            },
          ],
        },
        {
          heading: '2. पैकिंग से पहले ऑर्डर रद्दीकरण',
          bullets: [
            {
              text: 'साइन-इन किए हुए खरीदार ऑर्डर की स्थिति Confirmed रहने तक ही (Packed या Out for Delivery होने से पहले) Orders अनुभाग से सीधे ऑर्डर रद्द कर सकते हैं।',
            },
            {
              text: 'Confirmed ऑर्डर रद्द करने पर उत्पाद स्टॉक तुरंत किसान की सूची में बहाल हो जाता है। COD भुगतान डिलीवरी पर ही होने के कारण ऑनलाइन रिफंड की आवश्यकता नहीं होती।',
            },
          ],
        },
        {
          heading: '3. डिस्पैच के बाद और डिलीवरी संबंधी समस्याएँ',
          paragraphs: [
            'जब किसान किसी आइटम को Packed या Out for Delivery चिह्नित कर देता है, तो ऐप में स्व-सेवा रद्दीकरण बंद हो जाता है।',
          ],
          ownerNote: {
            label: '[मालिक समीक्षा आवश्यक: डिलीवरी के बाद रिफंड और वापसी नियम]',
            text: 'खराब, क्षतिग्रस्त या कम प्राप्त हुए COD उत्पादों के लिए निरीक्षण समय-सीमा, प्रतिस्थापन/रिफंड नियम और support@fasalya.in या हेल्पलाइन प्रक्रिया परिभाषित करें।',
          },
        },
      ],
    },
  },
}
