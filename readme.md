# KairoTech

Full-stack e-commerce web application built with React, Redux Toolkit (RTK Query), Node.js, Express, and MongoDB Atlas. Features a dual-mode (Light / Dark) responsive storefront, keyword search, category and sort filtering, stock-status indicators, shopping cart and PayPal checkout, HTTP-only JWT authentication with a one-click demo shopper login, and an admin dashboard for managing products, users, and orders.

## Live Demo

- **Storefront:** [https://kairotechstore.vercel.app](https://kairotechstore.vercel.app)
- **API:** [https://kairotech-api-seven.vercel.app](https://kairotech-api-seven.vercel.app) ([Health Check](https://kairotech-api-seven.vercel.app/api/health))
- **Demo Shopper Account:** `john@email.com` / `123456` _(non-admin customer account — also available via the **Fill Demo Shopper** button on `/login`)_

## Screenshots

| Desktop View |                                                          Mobile View                                                          |
| :----------: | :---------------------------------------------------------------------------------------------------------------------------: |
|              | &lt;img src=&quot;./docs/screenshots/mobile.png&quot; alt=&quot;KairoTech Mobile Storefront&quot; width=&quot;240&quot; /&gt; |

## Tech Stack

- **Frontend:** React (Create React App), React Router v6, Redux Toolkit & RTK Query, React Bootstrap, Custom CSS Design System (Light & Dark themes)
- **Backend:** Node.js (ESM), Express, Mongoose, JSON Web Tokens (`cookie-parser`), `bcryptjs`, `multer`, `cors`
- **Database:** MongoDB Atlas
- **Hosting:** Vercel (decoupled frontend and serverless Express API deployments)

## Core Features

- **Responsive Dual-Mode Storefront:** Light Studio and Dark Obsidian themes persisted in `localStorage` with a no-flash initialization script, split editorial hero carousel (prioritizing in-stock featured products), and a responsive 3 / 2 / 1-column product grid.
- **Catalog Discovery:** Keyword search, category filter pills, sort dropdown, stock badges (`Only X left` / `Out of stock`), star-rating reviews, empty-state handling, and filter-preserving pagination.
- **Cart & Checkout:** Persistent shopping cart, shipping step, payment method selection, server-calculated order totals, and PayPal checkout integration.
- **Authentication & Role-Based Access:** Password hashing with `bcryptjs`, HTTP-only JWT cookies, protected routes, one-click Demo Shopper login, and admin management for products, users, and order delivery status.

## Engineering & Security Hardening

Beyond the baseline storefront, the codebase includes targeted production and security fixes:

- **Authorization & IDOR Prevention:** Restricted `GET /api/orders/:id` and `PUT /api/orders/:id/pay` to the order owner or an admin, added an `isPaid` replay guard, and stripped password hashes (`.select('-password')`) from admin user queries.
- **Server-Side Price & Inventory Integrity:** Rejected arbitrary client item fields in `addOrderItems`, pulled prices/metadata directly from MongoDB, validated positive integer quantities against `countInStock`, and atomically decremented stock with rollback protection.
- **Input Validation & Query Hardening:** Escaped regex metacharacters on search keywords, enforced string type checks on auth/search/category inputs to prevent NoSQL operator injection, clamped pagination numbers (`>= 1`), validated review ratings (`1–5`), and guarded `updateUser` against unsafe `Boolean()` coercion.
- **Auth, Headers & Redirect Safety:** Added security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, disabled `x-powered-by`), rate-limited `POST /api/users/auth` and `POST /api/users`, aligned cross-site cookie flags (`sameSite: 'none'`, `secure: true` in production), sanitized login `redirect` parameters against open redirects, and moved logout state cleanup into `finally`.
- **Upload & Serverless Resilience:** Protected `POST /api/upload` with `protect` and `admin` middleware, anchored file-extension and MIME regexes (`^...$`), normalized Windows paths, cached the Mongoose connection across serverless invocations, and returned a clean `501` for local disk uploads when running on Vercel's read-only filesystem.

## Running Locally

### 1. Prerequisites

- Node.js 18+
- A MongoDB Atlas cluster (or local MongoDB instance)
- PayPal developer sandbox credentials (optional, for testing checkout)

### 2. Install Dependencies

```bash
npm install
npm install --prefix frontend
```

### 3. Environment Variables

Create a `.env` file in the project root:

```env
NODE_ENV=development
PORT=5000
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_random_jwt_secret
FRONTEND_URL=http://localhost:3000
PAYPAL_CLIENT_ID=your_paypal_sandbox_client_id
PAYPAL_APP_SECRET=your_paypal_sandbox_secret
PAYPAL_API_URL=https://api-m.sandbox.paypal.com
PAGINATION_LIMIT=8
```

### 4. Seed Sample Data (Optional)

```bash
npm run data:import
# To wipe seeded data:
npm run data:destroy
```

### 5. Start Development Servers

Runs the Express API on `http://localhost:5000` and React client on `http://localhost:3000`:

```bash
npm run dev
```

## Deployment (Vercel Split Setup)

1. **Backend (`kairotech-api`, Root Directory: `/`):**
   - Exposes the Express app via root `server.js` (re-exporting `backend/server.js`).
   - Override Build Command to `echo "skip frontend build"`.
   - Set production environment variables: `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET`, `FRONTEND_URL=https://kairotechstore.vercel.app`, `PAYPAL_CLIENT_ID`, `PAYPAL_APP_SECRET`, `PAYPAL_API_URL`, and `PAGINATION_LIMIT=8`.
2. **Frontend (`kairotech`, Root Directory: `frontend`):**
   - Set `REACT_APP_API_URL=https://kairotech-api-seven.vercel.app` (no trailing slash).
   - Redeploy whenever `REACT_APP_API_URL` changes (Create React App embeds env vars at build time).

_Note on admin image uploads:_ Because Vercel serverless functions have a read-only filesystem outside `/tmp`, local `multer` disk uploads are intentionally disabled in production (`501`). Existing seeded product images in `frontend/public/images` serve normally; production admin uploads should be wired to Cloudinary, AWS S3, or Vercel Blob.

## Author & License

Built and maintained by **Mohamed Elrefaei**. Licensed under the MIT License.
