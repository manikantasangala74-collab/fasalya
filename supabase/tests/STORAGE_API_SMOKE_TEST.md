# FASALYA Storage API Smoke Test (`product-images`)

Manual smoke-test procedure for verifying Supabase Storage bucket `product-images` access controls and direct public URL delivery against a deployed or local Supabase Storage instance.

SQL policy assertions in `supabase/tests/0001_permission_tests.sql` only inspect `storage.buckets` configuration and `pg_catalog.pg_policies` metadata; they do not invoke the Supabase Storage HTTP server or prove public URL object retrieval.

## Prerequisites & Placeholders

Never commit or paste real API keys, service-role keys, or user passwords into test logs. Replace placeholders in your shell session only:

- `<SUPABASE_URL>`: Project API base URL (e.g., `http://127.0.0.1:54321` or staging project URL)
- `<SUPABASE_ANON_KEY>`: Project public anon key (`apikey` header)
- `<FARMER1_JWT>` / `<FARMER1_UID>`: Access token and Auth UUID of an onboarded farmer (has a `public.farmer_profiles` row)
- `<FARMER2_JWT>` / `<FARMER2_UID>`: Access token and Auth UUID of a second onboarded farmer (has a `public.farmer_profiles` row)
- `<CUSTOMER_JWT>` / `<CUSTOMER_UID>`: Access token and Auth UUID of a regular customer (no `public.farmer_profiles` row)
- `<SAMPLE_JPG_PATH>`: Path to a local `.jpg` image file under 5 MB (`image/jpeg`, `image/png`, or `image/webp`)

### Two-Farmer Fixture Setup (Upload Real Farmer 2 Object First)

Before running the cross-farmer listing checks below, authenticate as **Farmer 2** (`<FARMER2_JWT>`) and upload a real object into Farmer 2's folder so tests verify against an actual existing file rather than an empty folder:

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/product-images/<FARMER2_UID>/farmer2-test.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER2_JWT>" \
  -H "Content-Type: image/jpeg" \
  --data-binary "@<SAMPLE_JPG_PATH>"
```

**Expected prerequisite result:** `HTTP/1.1 200 OK` (with `"Key": "product-images/<FARMER2_UID>/farmer2-test.jpg"`).

---

## 1. Farmer Uploads an Image via Storage API

Upload a product image inside `<FARMER1_UID>/`:

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/product-images/<FARMER1_UID>/smoke-tomatoes.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER1_JWT>" \
  -H "Content-Type: image/jpeg" \
  --data-binary "@<SAMPLE_JPG_PATH>"
```

**Expected result:** `HTTP/1.1 200 OK` (with `"Key": "product-images/<FARMER1_UID>/smoke-tomatoes.jpg"`).

---

## 2. Farmer Can Access Own Image and Cannot List Another Farmer's Existing Image

1. List objects strictly under `<FARMER1_UID>/` and download via authenticated Storage endpoint using `<FARMER1_JWT>`:

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/list/product-images" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER1_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"prefix":"<FARMER1_UID>/","limit":20}'

curl -I "<SUPABASE_URL>/storage/v1/object/authenticated/product-images/<FARMER1_UID>/smoke-tomatoes.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER1_JWT>"
```

**Expected result:** Listing returns `smoke-tomatoes.jpg` inside `<FARMER1_UID>/`; authenticated download returns `HTTP/1.1 200 OK`.

2. Stay authenticated as **Farmer 1** (`<FARMER1_JWT>`) and attempt to list `<FARMER2_UID>/` (which contains the real uploaded file `<FARMER2_UID>/farmer2-test.jpg` from setup):

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/list/product-images" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER1_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"prefix":"<FARMER2_UID>/","limit":20}'
```

**Expected result:** Listing returns an empty JSON array `[]` — Farmer 1 cannot see Farmer 2's existing `farmer2-test.jpg` object due to `product_images_farmer_select_own`.

---

## 3. Farmer Cannot Upload Into Another Farmer's Folder

Attempt to upload under `<FARMER2_UID>/` while authenticated as Farmer 1:

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/product-images/<FARMER2_UID>/forged.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER1_JWT>" \
  -H "Content-Type: image/jpeg" \
  --data-binary "@<SAMPLE_JPG_PATH>"
```

Also verify unprefixed upload (`.../product-images/root-forged.jpg`) with Farmer 1's JWT.

**Expected result:** `HTTP/1.1 400` or `403 Unauthorized` (`new row violates row-level security policy` from `product_images_farmer_insert`).

---

## 4. Customer Cannot Upload Product Images

Attempt upload while authenticated as a customer without a `public.farmer_profiles` record (even under their own `<CUSTOMER_UID>/` folder):

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/product-images/<CUSTOMER_UID>/customer-test.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <CUSTOMER_JWT>" \
  -H "Content-Type: image/jpeg" \
  --data-binary "@<SAMPLE_JPG_PATH>"
```

**Expected result:** `HTTP/1.1 400` or `403 Unauthorized` (`new row violates row-level security policy` because `public.current_farmer_profile_id()` evaluates to `NULL`).

---

## 5. Anonymous User Cannot List Bucket Contents

Attempt to list the `product-images` bucket using only the anon key (no user JWT):

```bash
curl -i -X POST "<SUPABASE_URL>/storage/v1/object/list/product-images" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <SUPABASE_ANON_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"prefix":"","limit":100}'
```

Also repeat with `"prefix":"<FARMER1_UID>/"`.

**Expected result:** Returns an empty JSON array `[]` (or authorization failure), confirming anonymous callers cannot enumerate files in `product-images` now that `product_images_public_select` has been removed.

---

## 6. Anonymous User Can Retrieve a Known Image via Its Public URL

Fetch the exact public URL stored in `public.products.image_url` without an `Authorization` header:

```bash
curl -I "<SUPABASE_URL>/storage/v1/object/public/product-images/<FARMER1_UID>/smoke-tomatoes.jpg"
```

Optionally verify body retrieval in a browser or HTTP GET without credentials.

**Expected result:** `HTTP/1.1 200 OK` with `content-type: image/jpeg`, because `storage.buckets.public = true` serves known public object URLs directly without requiring an anonymous `SELECT` RLS policy on `storage.objects`.

---

## Cleanup (Optional on Staging/Local)

Delete both temporary smoke-test objects using each owning farmer's token:

```bash
curl -i -X DELETE "<SUPABASE_URL>/storage/v1/object/product-images/<FARMER1_UID>/smoke-tomatoes.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER1_JWT>"

curl -i -X DELETE "<SUPABASE_URL>/storage/v1/object/product-images/<FARMER2_UID>/farmer2-test.jpg" \
  -H "apikey: <SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <FARMER2_JWT>"
```
