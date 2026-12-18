import catFruitsImg from '../assets/images/cat-fruits.webp'
import catGrainsImg from '../assets/images/cat-grains.webp'
import catVegetablesImg from '../assets/images/cat-vegetables.webp'
import prodBasmatiImg from '../assets/images/prod-basmati.webp'
import prodCarrotsImg from '../assets/images/prod-carrots.webp'
import prodMangoesImg from '../assets/images/prod-mangoes.webp'
import prodPomegranateImg from '../assets/images/prod-pomegranate.webp'
import prodSpinachImg from '../assets/images/prod-spinach.webp'
import prodTomatoesImg from '../assets/images/prod-tomatoes.webp'
import prodWheatImg from '../assets/images/prod-wheat.webp'
import type {
  Category,
  CustomerProfile,
  DeliveryLocation,
  FarmerProfile,
  OrderRecord,
  ProcessStep,
  Product,
  ValuePillar,
} from '../types/marketplace'

export const DELIVERY_LOCATIONS: DeliveryLocation[] = [
  {
    id: 'pune-baner',
    area: 'Baner, Balewadi High St',
    city: 'Pune',
    pincode: '411045',
    etaMinutes: 18,
    hubName: 'Wakad Farm Hub',
  },
  {
    id: 'pune-kothrud',
    area: 'Kothrud, Paud Road',
    city: 'Pune',
    pincode: '411038',
    etaMinutes: 22,
    hubName: 'Mulshi Collection Point',
  },
  {
    id: 'mumbai-bandra',
    area: 'Bandra West, Pali Hill',
    city: 'Mumbai',
    pincode: '400050',
    etaMinutes: 16,
    hubName: 'Bandra Cold Hub',
  },
  {
    id: 'bengaluru-indiranagar',
    area: 'Indiranagar, 100 Ft Rd',
    city: 'Bengaluru',
    pincode: '560038',
    etaMinutes: 15,
    hubName: 'Hoskote Farm Hub',
  },
]

export const QUICK_SEARCH_TAGS = [
  'Tomatoes',
  'Alphonso',
  'Basmati',
  'Palak',
  'Carrots',
  'Wheat',
]

export const PRODUCT_IMAGE_PRESETS = [
  { id: 'tomatoes', label: 'Vine Tomatoes', image: prodTomatoesImg },
  { id: 'carrots', label: 'Organic Carrots', image: prodCarrotsImg },
  { id: 'spinach', label: 'Leafy Spinach', image: prodSpinachImg },
  { id: 'mangoes', label: 'Alphonso Mangoes', image: prodMangoesImg },
  { id: 'pomegranate', label: 'Bhagwa Pomegranates', image: prodPomegranateImg },
  { id: 'basmati', label: 'Basmati Rice', image: prodBasmatiImg },
  { id: 'wheat', label: 'Sharbati Wheat', image: prodWheatImg },
  { id: 'veg-basket', label: 'Seasonal Veg Basket', image: catVegetablesImg },
]

export const CATEGORIES: Category[] = [
  {
    id: 'vegetables',
    name: 'Fresh Vegetables',
    shortName: 'Vegetables',
    tagline: 'Morning harvests from local vegetable belts.',
    itemCount: 38,
    originNote: 'Nashik & Solan',
    image: catVegetablesImg,
    imageAlt: 'Woven basket of fresh Indian vegetables including tomatoes, spinach, carrots, and okra',
  },
  {
    id: 'fruits',
    name: 'Fresh Fruits',
    shortName: 'Fruits',
    tagline: 'Tree-ripened orchard fruits with farm traceability.',
    itemCount: 24,
    originNote: 'Ratnagiri & Solapur',
    image: catFruitsImg,
    imageAlt: 'Wooden crate filled with ripe Alphonso mangoes, pomegranates, guavas, and bananas',
  },
  {
    id: 'grains',
    name: 'Grains & Crops',
    shortName: 'Grains & Crops',
    tagline: 'Single-origin wheat, aged basmati, pulses, and millets.',
    itemCount: 31,
    originNote: 'Sehore & Dehradun',
    image: catGrainsImg,
    imageAlt: 'Burlap sacks and clay bowls of golden wheat, basmati rice, lentils, and millet',
  },
]

export const PRODUCTS: Product[] = [
  {
    id: 'prod-nashik-tomatoes',
    name: 'Heirloom Vine Tomatoes',
    category: 'vegetables',
    pricePerKg: 42,
    mrpPerKg: 54,
    bulkPricePerKg: 35,
    minBulkKg: 10,
    unitLabel: '1 kg',
    farmerName: 'Ramesh Deshmukh',
    location: 'Nashik, MH',
    availability: 'in-stock',
    stockKg: 140,
    harvestWindow: 'Picked 6 AM',
    grade: 'Residue-Free • Grade A',
    description:
      'Sun-ripened red heirloom tomatoes picked early morning in Nashik, ideal for daily home cooking and restaurant gravies.',
    image: prodTomatoesImg,
    imageAlt: 'Fresh ripe red heirloom tomatoes on the vine in a ceramic dish',
  },
  {
    id: 'prod-ratnagiri-mangoes',
    name: 'Ratnagiri Alphonso Mangoes',
    category: 'fruits',
    pricePerKg: 260,
    mrpPerKg: 310,
    bulkPricePerKg: 225,
    minBulkKg: 10,
    unitLabel: '1 kg',
    farmerName: 'Suresh Sawant',
    location: 'Ratnagiri, MH',
    availability: 'limited',
    stockKg: 24,
    harvestWindow: 'Carbide-Free',
    grade: 'GI Tagged • Export Lot',
    description:
      'Hay-ripened Devgad & Ratnagiri Alphonso mangoes harvested by hand with rich saffron aroma and zero artificial ripening.',
    image: prodMangoesImg,
    imageAlt: 'Golden Ratnagiri Alphonso mangoes with a halved mango showing saffron pulp',
  },
  {
    id: 'prod-solan-carrots',
    name: 'Organic Mountain Carrots',
    category: 'vegetables',
    pricePerKg: 58,
    mrpPerKg: 72,
    bulkPricePerKg: 48,
    minBulkKg: 10,
    unitLabel: '1 kg',
    farmerName: 'Kavita Thakur',
    location: 'Solan, HP',
    availability: 'in-stock',
    stockKg: 95,
    harvestWindow: 'Farm Fresh',
    grade: 'Naturally Sweet • Crisp',
    description:
      'Cool-climate mountain carrots pulled with fresh greens, washed in spring water, and packed in breathable crates.',
    image: prodCarrotsImg,
    imageAlt: 'Bunch of fresh organic orange carrots with leafy green tops tied with jute twine',
  },
  {
    id: 'prod-dehradun-basmati',
    name: 'Aged Dehraduni Basmati Rice',
    category: 'grains',
    pricePerKg: 125,
    mrpPerKg: 150,
    bulkPricePerKg: 108,
    minBulkKg: 25,
    unitLabel: '1 kg',
    farmerName: 'Maheshwari FPO',
    location: 'Dehradun, UK',
    availability: 'in-stock',
    stockKg: 320,
    harvestWindow: '12-Mo Aged',
    grade: 'Extra-Long Aromatic Grain',
    description:
      'Single-origin 12-month aged Basmati harvested by Uttarakhand grower cooperatives for slender fluffy biryani and everyday rice.',
    image: prodBasmatiImg,
    imageAlt: 'Stoneware bowl and burlap pouch of long-grain white Dehraduni basmati rice',
  },
  {
    id: 'prod-sonipat-spinach',
    name: 'Tender Baby Palak Spinach',
    category: 'vegetables',
    pricePerKg: 48,
    mrpPerKg: 60,
    bulkPricePerKg: 39,
    minBulkKg: 10,
    unitLabel: '1 kg',
    farmerName: 'Harpreet Singh',
    location: 'Sonipat, HR',
    availability: 'in-stock',
    stockKg: 60,
    harvestWindow: '5 AM Harvest',
    grade: 'Triple-Washed Farm Cut',
    description:
      'Crisp, tender baby palak harvested before sunrise and chilled at local farm collection hubs to lock in leaf freshness.',
    image: prodSpinachImg,
    imageAlt: 'Fresh dark-green baby palak spinach bunches with morning dew on wooden board',
  },
  {
    id: 'prod-solapur-pomegranate',
    name: 'Solapur Bhagwa Pomegranates',
    category: 'fruits',
    pricePerKg: 145,
    mrpPerKg: 175,
    bulkPricePerKg: 124,
    minBulkKg: 15,
    unitLabel: '1 kg',
    farmerName: 'Patil Orchards',
    location: 'Solapur, MH',
    availability: 'in-stock',
    stockKg: 110,
    harvestWindow: 'Orchard Lot',
    grade: 'Ruby Arils • High Juice',
    description:
      'Deep-red Bhagwa pomegranates packed with sweet, soft-seeded arils suited for household snacking, juice bars, and grocers.',
    image: prodPomegranateImg,
    imageAlt: 'Fresh ruby-red Solapur Bhagwa pomegranates with one cut open on ceramic plate',
  },
  {
    id: 'prod-sehore-wheat',
    name: 'MP Sharbati Golden Wheat',
    category: 'grains',
    pricePerKg: 54,
    mrpPerKg: 66,
    bulkPricePerKg: 46,
    minBulkKg: 25,
    unitLabel: '1 kg',
    farmerName: 'Narmada Krishi Co-op',
    location: 'Sehore, MP',
    availability: 'in-stock',
    stockKg: 500,
    harvestWindow: 'Rabi Harvest',
    grade: 'Stone-Clean • Low Moisture',
    description:
      'Rain-fed Sehore Sharbati wheat grains prized for soft rotis and natural sweetness, machine-cleaned and sack-packed.',
    image: prodWheatImg,
    imageAlt: 'Plump golden Sharbati wheat grains in an earthen bowl with wooden scoop',
  },
  {
    id: 'prod-pune-seasonal-basket',
    name: 'Sahyadri Seasonal Veg Crate',
    category: 'vegetables',
    pricePerKg: 64,
    mrpPerKg: 80,
    bulkPricePerKg: 54,
    minBulkKg: 15,
    unitLabel: '1 kg',
    farmerName: 'Sahyadri Growers',
    location: 'Pune, MH',
    availability: 'out-of-stock',
    stockKg: 0,
    harvestWindow: 'Next Lot 6 AM',
    grade: 'Mixed Farm Box',
    description:
      'Curated assortment of seasonal okra, tomatoes, carrots, and greens harvested together by Sahyadri smallholders.',
    image: catVegetablesImg,
    imageAlt: 'Assorted seasonal vegetables harvested from Sahyadri farms',
  },
]

export const INITIAL_ORDERS: OrderRecord[] = [
  {
    id: 'FSL-2026-1042',
    createdAt: 'Today, 08:15 AM',
    buyerName: 'Priya Nair',
    buyerSegment: 'household',
    deliveryAddress: 'Baner, Balewadi High St, Pune 411045',
    etaLabel: 'Delivered in 17 mins',
    status: 'delivered',
    items: [
      {
        productId: 'prod-nashik-tomatoes',
        name: 'Heirloom Vine Tomatoes',
        quantityKg: 2,
        unitPrice: 42,
        farmerName: 'Ramesh Deshmukh',
        image: prodTomatoesImg,
      },
      {
        productId: 'prod-sonipat-spinach',
        name: 'Tender Baby Palak Spinach',
        quantityKg: 1,
        unitPrice: 48,
        farmerName: 'Harpreet Singh',
        image: prodSpinachImg,
      },
    ],
    totalAmount: 132,
    notes: 'Leave basket with security desk if unavailable.',
    isSamplePreview: true,
  },
  {
    id: 'FSL-2026-1058',
    createdAt: 'Today, 11:40 AM',
    buyerName: 'GreenLeaf Bistro & Kitchen',
    buyerSegment: 'horeca',
    deliveryAddress: 'Bandra West, Pali Hill, Mumbai 400050',
    etaLabel: 'Arriving in ~16 mins',
    status: 'packed',
    items: [
      {
        productId: 'prod-nashik-tomatoes',
        name: 'Heirloom Vine Tomatoes',
        quantityKg: 15,
        unitPrice: 35,
        farmerName: 'Ramesh Deshmukh',
        image: prodTomatoesImg,
      },
      {
        productId: 'prod-solan-carrots',
        name: 'Organic Mountain Carrots',
        quantityKg: 10,
        unitPrice: 48,
        farmerName: 'Kavita Thakur',
        image: prodCarrotsImg,
      },
    ],
    totalAmount: 1005,
    notes: 'Kitchen receiving gate — B2B bulk lot.',
    isSamplePreview: true,
  },
  {
    id: 'FSL-2026-1061',
    createdAt: 'Today, 02:10 PM',
    buyerName: 'Annapurna Supermart',
    buyerSegment: 'retailer',
    deliveryAddress: 'Indiranagar, 100 Ft Rd, Bengaluru 560038',
    etaLabel: 'Hub Confirmation Pending',
    status: 'confirmed',
    items: [
      {
        productId: 'prod-sehore-wheat',
        name: 'MP Sharbati Golden Wheat',
        quantityKg: 25,
        unitPrice: 46,
        farmerName: 'Narmada Krishi Co-op',
        image: prodWheatImg,
      },
    ],
    totalAmount: 1150,
    notes: 'Retail shelf restock lot.',
    isSamplePreview: true,
  },
]

export const DEFAULT_CUSTOMER_PROFILE: CustomerProfile = {
  fullName: 'Priya Nair',
  phone: '+91 98230 44120',
  email: 'priya.nair@example.in',
  defaultSegment: 'household',
  businessName: 'GreenLeaf Bistro / Annapurna Kirana',
  savedAddress: 'Baner, Balewadi High St, Pune 411045',
  city: 'Pune',
}

export const DEFAULT_FARMER_PROFILE: FarmerProfile = {
  farmerName: 'Ramesh Deshmukh',
  farmName: 'Deshmukh Krishi Farm',
  phone: '+91 94220 71890',
  district: 'Nashik',
  state: 'Maharashtra',
  primaryCrops: 'Tomatoes, Onions, Leafy Greens',
  fpoMemberId: 'MH-NSK-FPO-204',
}

export const VALUE_PILLARS: ValuePillar[] = [
  {
    id: 'direct-connection',
    title: 'Direct Farmer Connection',
    description:
      'Sourced directly from verified farmers and FPOs with zero multi-tier mandi brokers.',
    metric: '120+ Farms',
    iconName: 'handshake',
  },
  {
    id: 'fresh-products',
    title: 'Fresh Farm Products',
    description:
      'Morning harvests dispatched from nearby regional cold hubs within minutes of ordering.',
    metric: 'Same-Day Harvest',
    iconName: 'leaf',
  },
  {
    id: 'fair-pricing',
    title: 'Fair Pricing',
    description:
      'Transparent farm-gate rates that pay growers more while keeping daily baskets affordable.',
    metric: '0% Middlemen',
    iconName: 'scale',
  },
  {
    id: 'local-farmers',
    title: 'Supporting Local Farmers',
    description:
      'Predictable household and business demand with timely digital farmer settlements.',
    metric: '18+ Districts',
    iconName: 'sprout',
  },
]

export const HOW_IT_WORKS_STEPS: ProcessStep[] = [
  {
    stepNumber: '01',
    title: 'Discover fresh products',
    description:
      'Search or tap through morning vegetables, orchard fruits, and single-origin grains.',
    detail: 'Live local hub availability.',
  },
  {
    stepNumber: '02',
    title: 'Select products from farmers',
    description:
      'Check grower name, origin district, and per-kg rate, then tap ADD to fill your basket.',
    detail: 'Household & bulk B2B tiers.',
  },
  {
    stepNumber: '03',
    title: 'Place your order',
    description:
      'Confirm delivery to your doorstep in minutes directly from your nearest FASALYA farm hub.',
    detail: 'Home, hotel & store dispatch.',
  },
]
