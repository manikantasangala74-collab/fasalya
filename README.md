# FASALYA — Digital Agricultural Marketplace Connecting Farmers and Buyers

> **“From Farmers to Every Home.”**

**Course:** Community Project (`25CS207`) — III Semester B.E. in Computer Science and Engineering  
**Institution:** Cambridge Institute of Technology, K. R. Puram, Bengaluru – 560036  
**Academic Year:** 2026–2027  

---

## Project Overview

**FASALYA** is a multilingual, role-aware digital agricultural marketplace engineered to connect verified farmers directly with **Individual Customers**, **Restaurants (HoReCa)**, and **Retailers**. Built with **React**, **TypeScript**, **Vite**, and **Supabase (PostgreSQL, Auth, Storage, Edge Functions, Realtime)**, the platform enables direct farm-to-buyer commerce across **Fresh Vegetables**, **Fresh Fruits**, and **Grains & Crops** with Cash on Delivery (COD) settlement and PostgreSQL Row-Level Security (RLS).

> **Current Stage Notice:** FASALYA is developed and verified locally against a staging Supabase environment. It currently supports **Cash on Delivery (COD)** only (no UPI, Razorpay, or online payment gateways are integrated), and external SMTP/Resend email dispatch is unconfigured and disabled.

---

## Problem Statement

Through exploratory interaction with three farmers, our team identified a core community challenge: **farmers are not getting fair prices for their agricultural produce** due to heavy dependence on intermediaries, limited direct access to household and commercial buyers, lack of multilingual tools, and fragmented retail/bulk ordering channels.

**Primary Objective:**

> *To develop a digital agricultural marketplace that connects farmers directly with individual customers, restaurants and retailers, helping farmers reach more buyers, improve market access and get fair prices for their produce.*

### Supporting Objectives
- Enable verified farmers to list, update, pause, and manage agricultural produce digitally.
- Remove unnecessary intermediary friction between producers and buyers.
- Provide fast produce search, category filtering, and farm-origin product details.
- Support B2B bulk procurement with minimum order quantities and recurring wholesale inquiries for verified restaurants and retailers.
- Deliver full multilingual accessibility in **English**, **Kannada**, **Telugu**, and **Hindi**.

---

## Key Features

### Farmer Module (`FarmerDashboardView`, `FarmerOnboardingForm`)
- Dedicated farmer registration (`register_as_farmer`) with Admin verification workflow (`pending`, `approved`, `rejected` with feedback).
- Verified-only produce publishing (`products_insert_own_farmer` RLS gate) across `vegetables`, `fruits`, and `grains`.
- Product CRUD with retail price, MRP, bulk wholesale price, minimum bulk quantity, harvest details, pause/resume toggle, and stock sync trigger.
- Product image uploads (`JPG`, `PNG`, `WEBP` up to 5 MB) to UID-scoped Supabase Storage (`product-images`).
- Sequential item fulfillment (`confirmed` → `packed` → `out-for-delivery` → `delivered`), automatically marking COD `paid` once fully delivered.

### Customer & B2B Buyer Modules (`Marketplace`, `CartDrawer`, `OrdersView`, `BulkProcurementView`, `ProfileView`)
- Category browsing, instant search, sorting, and detailed product inspection modal.
- Saved delivery addresses with 6-digit PIN code validation and hub ETA estimates.
- Server-authoritative **Cash on Delivery (COD)** checkout (`create_checkout_order`) computing retail vs wholesale line totals and deducting stock atomically.
- Order history tracking and eligible order cancellation (`buyer_cancel_order`) with automatic stock restoration.
- Verified Restaurant (HoReCa) and Retailer onboarding unlocking wholesale pricing and bulk supply inquiries (`bulk_inquiries`).
- Strict demo-data guardrail (`VITE_ENABLE_DEMO_DATA=true` opt-in only) so visitors never mistake sample products for real farm listings.

### Admin, Notifications & Localization (`AdminDashboardView`, `NotificationCentre`, `LegalView`, `src/i18n/`)
- Trusted server-side Admin checks (`app_metadata.role === 'admin'`) enforced in Supabase Edge Functions (`admin-farmer-verification`, `admin-inquiries`) with explicit allowlisted CORS (`_shared/cors.ts`).
- Real-time in-app **Notification Centre** scoped by `recipient_id = auth.uid()` with deduplication keys, unread badge (`99+` cap), mark-one-read, and mark-all-read RPCs.
- Complete **4-language switcher** (**English**, **ಕನ್ನಡ**, **తెలుగు**, **हिन्दी**) persisted locally, including localized draft legal pages (`Privacy Policy`, `Terms of Service`, `COD Cancellation & Refund Policy`).
- Responsive layout verified at `390 px` (mobile), `768 px` (tablet), and `1440 px` (desktop).

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript 6, Vite 8 |
| Styling & Performance | Custom responsive CSS, `React.lazy` code splitting, WebP image assets |
| Backend & Database | Supabase, PostgreSQL (Migrations `0001`–`0006` with RLS, triggers & RPCs) |
| Authentication & Media | Supabase Auth (JWT & `app_metadata` claims), Supabase Storage (`product-images`) |
| Serverless & Realtime | Supabase Edge Functions (Deno), Supabase Realtime (`postgres_changes`) |
| Quality & Testing | Node Test Runner (`node --test`), TypeScript (`tsc`), ESLint, PostgreSQL SQL test suites |

---

## System Architecture

FASALYA follows a **Three-Layer Client–BaaS Architecture**:

```text
+-----------------------------------------------------------------------+
| 1. PRESENTATION LAYER (React 19 + TypeScript + Vite SPA)              |
|    - Storefront, CartDrawer, Orders, Farmer Hub, Bulk B2B, Admin      |
|    - URL History Routing, ViewErrorBoundary, PageLoadingFallback      |
|    - 4-Language i18n (EN / KN / TE / HI) & NotificationCentre Drawer  |
+-----------------------------------+-----------------------------------+
                                    | HTTPS (JWT) / PostgREST / WSS
+-----------------------------------v-----------------------------------+
| 2. APPLICATION & SECURITY API LAYER (Supabase + Edge Functions)       |
|    - Supabase Auth (Email/Password login, recovery, app_metadata)     |
|    - Row-Level Security (RLS) isolating buyers, farmers & admins      |
|    - Atomic PostgreSQL RPCs (create_checkout_order, buyer_cancel)     |
|    - Deno Edge Functions (admin-farmer-verification, admin-inquiries) |
+-----------------------------------+-----------------------------------+
                                    | SQL Transactions / Storage API
+-----------------------------------v-----------------------------------+
| 3. DATA PERSISTENCE & STORAGE LAYER                                   |
|    - PostgreSQL Tables: profiles, farmer_profiles, products,          |
|      delivery_addresses, orders, order_items, bulk_inquiries,         |
|      contact_inquiries, notifications, notification_email_jobs        |
|    - Supabase Storage: `product-images` (farmer UID path policies)    |
+-----------------------------------------------------------------------+
```

---

## Installation & Local Development Instructions

### Prerequisites
- **Node.js** (v20+ recommended) and **npm**
- A **Supabase** project (local via Docker/Supabase CLI or a staging cloud project)

### 1. Clone the Repository & Install Dependencies
```bash
git clone https://github.com/<your-github-username>/fasalya.git
cd fasalya
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Supabase URL and anonymous public key:
```bash
cp .env.example .env.local
```
Update `.env.local`:
```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_ENABLE_DEMO_DATA=false
```
> **Security Note:** Never put `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or SMTP/Resend secrets in `.env.local` or any `VITE_*` variable.

### 3. Apply Database Schema (Supabase PostgreSQL)
Run the SQL migrations in `supabase/migrations/` in numeric order (`0001` through `0006`) against your development/staging PostgreSQL database. *(Note: `supabase/functions/dispatch-notification-emails` is disabled unless transactional email secrets are intentionally configured server-side.)*

### 4. Start the Local Development Server
```bash
npm run dev
```
Open the local URL printed by Vite (typically `http://localhost:5173/`).

### 5. Run Tests, Type Check, Lint & Build
```bash
npm test
npx tsc --noEmit -p tsconfig.app.json
npm run lint
npm run build
npm run preview
```

---

## Project Screenshots

> Add links or local screenshot embeds (`docs/screenshots/...`) before showcasing publicly:
- **Homepage & Fresh Produce Categories** — *Hero banners, Farmer Hub CTA, and Vegetables/Fruits/Grains filter tiles*
- **Marketplace & Product Details** — *Live verified product browsing, search, sorting, and retail/wholesale modal*
- **Cart Drawer & Cash on Delivery Checkout** — *PIN-validated delivery addresses and atomic COD order placement*
- **Farmer & FPO Seller Dashboard** — *Farm onboarding status, product CRUD, image uploads, and order fulfillment*
- **Bulk Procurement Portal (HoReCa / Retail)** — *Wholesale pricing tiers and recurring inquiry submission*
- **Admin Verification & Notification Centre** — *Farmer/business review tabs, inquiry moderation, and 4-language Realtime alerts*

---

## Future Enhancements

- Public production web deployment with finalized legal entity details and HTTPS origin policies.
- Dedicated Android/iOS mobile application for simplified farm photo uploads and order updates.
- Online payment gateway integration (UPI / Razorpay) alongside Cash on Delivery.
- Rural collection hub scheduling and live delivery route tracking.
- Transactional email and mobile push notifications (activating the existing Migration `0003` outbox architecture).
- Live regional AGMARKNET mandi benchmark price integration and analytics dashboards.
- Additional regional Indian languages and structured pilot testing with farmers and buyers.

---

## Team Members

Department of Computer Science and Engineering — **Cambridge Institute of Technology, Bengaluru**  
Course: **Community Project (`25CS207`)** | III Semester (`2026–2027`)

| Sl. No. | Student Name | USN |
|---:|---|---|
| 1 | Sangala Manikanta | `1CD25CS189` |
| 2 | Reknar Tanay | `1CD25CS176` |
| 3 | Sai Hari Prasad D | `1CD25CS186` |
