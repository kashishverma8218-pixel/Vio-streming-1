# Cloudflare R2 Setup Guide (VIO Streaming)

VIO Streaming now supports **Cloudflare R2** for zero-egress, per-user isolated cloud video/media storage alongside Firebase Firestore (account metadata) and your existing Google Cloud Storage routes.

## How Account & Storage Isolation Works
- Every signed-in Google/Gmail user is mapped to their verified Firebase `uid`.
- Every uploaded video, reel, thumbnail, avatar, and settings backup is stored strictly inside `users/{uid}/...`.
- The backend verifies the Firebase ID token on **every** `/api/r2/*` request and blocks path traversal (`..`, `\`, `\0`) and cross-user keys.
- **Zero phone storage bloat:** Videos over 32 MB upload directly from the phone/browser to Cloudflare R2 in **8 MiB multipart chunks** via short-lived presigned URLs. Heavy media is never cached in the Service Worker or `localStorage`.
- **Secrets stay on the server:** Never put R2 keys inside `VITE_*` variables, frontend code, or Android APK builds.

## Step 1: Create the R2 Bucket
1. Open Cloudflare Dashboard → **R2 Object Storage** → **Create bucket**.
2. Name it (example: `vio-streaming-media`) — lowercase letters, digits, and hyphens only.

## Step 2: Configure Bucket CORS (Required for Direct Phone Uploads)
In your R2 bucket → **Settings** → **CORS Policy**, add your exact web/app origins and expose **`ETag`** (required for multipart uploads):

```json
[
  {
    "AllowedOrigins": [
      "https://vio-streming-1.vercel.app",
      "https://localhost",
      "capacitor://localhost",
      "http://localhost:3000"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Length", "Authorization"],
    "ExposeHeaders": ["ETag", "Content-Length", "Accept-Ranges"],
    "MaxAgeSeconds": 3600
  }
]
```

*(Replace or add any additional production domain you serve VIO Streaming from.)*

## Step 3: Create Scoped R2 API Credentials
1. Cloudflare Dashboard → **R2** → **Manage R2 API Tokens** → **Create API token**.
2. Permissions: **Object Read & Write**, scoped strictly to your bucket (`vio-streaming-media`).
3. Copy:
   - **Account ID** (32-character hex string)
   - **Access Key ID**
   - **Secret Access Key**

## Step 4: Set Server Environment Variables
Add these strictly on your backend server / Cloud Run / hosting secrets (never commit them to Git):

```env
R2_ACCOUNT_ID="<32-char-hex-account-id>"
R2_ACCESS_KEY_ID="<r2-access-key-id>"
R2_SECRET_ACCESS_KEY="<r2-secret-access-key>"
R2_BUCKET_NAME="vio-streaming-media"
# Optional: custom HTTPS domain attached to your R2 bucket for public video/image streaming
R2_PUBLIC_BASE_URL=""
```

## Step 5: Verify Inside the App
1. Sign in with your Google/Gmail account.
2. Open **Settings → Storage & Cloud**.
3. Status will automatically switch from **Setup Needed** to **Connected** once the server environment variables are active.
4. Use **Upload Video / Image to R2**, **Backup Settings**, **Restore Settings**, and **Clear App Cache** (which clears temporary phone caches without deleting any cloud videos or account data).

## Notes on Costs & Privacy
- Cloudflare R2 has a published free tier (check Cloudflare's current R2 pricing for exact storage/operation limits). No app can honestly guarantee unlimited free storage.
- Videos are protected by HTTPS/TLS and per-user Firebase Auth checks on the backend; they are not end-to-end encrypted.
- If you want automatic cleanup of abandoned multipart uploads, enable an R2 **Lifecycle Rule** to abort incomplete multipart uploads after 2 days.
