# KairoTech — Electronics & Desk Gear

> A full-stack MERN eCommerce platform for electronics and desk gear, built with Express, MongoDB Atlas, React, Redux Toolkit, and hardened for split serverless deployment on Vercel.

## Features

- Full-featured shopping cart and checkout flow
- Product search, pagination, reviews, and ratings
- Top products hero carousel
- User authentication with JWT in HTTP-only cookies
- Admin dashboard for managing products, orders, and users
- PayPal payment integration

## Security & Serverless Hardening

- **IDOR Protection:** Order endpoints verify that the requesting user owns the order or has admin privileges before returning or modifying order details.
- **Upload Protection:** File upload routes enforce authentication/admin authorization and validate file types/extensions.
- **Password Exclusion:** User queries explicitly exclude password hashes (`.select('-password')`) from API responses.
- **Regex Escaping:** Search keywords are escaped before constructing MongoDB regular expressions to prevent regex injection and ReDoS.
- **Cross-Site Cookies:** Auth cookies are configured with `SameSite=None` and `Secure` in production, paired with `credentials: 'include'` in RTK Query (`fetchBaseQuery`) and strict CORS origin allowlisting for split-domain deployments.
- **Cached DB Connection:** MongoDB connections are cached across serverless function invocations to prevent connection pool exhaustion on Vercel.

## Local Setup

1. Clone the repository and install dependencies:

   ```bash
   npm install
   cd frontend && npm install
   ```

2. Create a `.env` file in the root directory with your environment variables:

   ```env
   NODE_ENV=development
   PORT=5000
   MONGO_URI=your_mongodb_connection_string
   JWT_SECRET=your_jwt_secret
   PAYPAL_CLIENT_ID=your_paypal_client_id
PAYPAL_APP_SECRET=your_paypal_sandbox_secret
PAYPAL_API_URL=https://api-m.sandbox.paypal.com
   FRONTEND_URL=http://localhost:3000
   ```

3. Seed the database with sample products and users:

   ```bash
   node backend/seeder.js
   ```

4. Run the backend and frontend locally:

   ```bash
   npm run dev
   ```

## Vercel Split Deployment

Deploy the backend API and React frontend as two separate Vercel projects:

1. **Backend Project:**
   - Import the repository in Vercel with the root directory set to `.`.
   - Set environment variables: `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET`, `PAYPAL_CLIENT_ID`, and `FRONTEND_URL` (your deployed frontend URL).
   - Deploy the Express API.

2. **Frontend Project:**
   - Import the repository in Vercel with the root directory set to `frontend`.
   - Set environment variable: `REACT_APP_API_URL` to your deployed backend Vercel URL (no trailing slash).
   - Deploy the React application.

## Screenshots

<!-- Replace placeholders with live deployment screenshots -->
| Home & Featured Gear | Product Details |
| :---: | :---: |
| _Pending: add `docs/screenshots/home-placeholder.png` (Home Screenshot)_ | _Pending: add `docs/screenshots/product-placeholder.png` (Product Screenshot)_ |

| Cart & Checkout | Admin Dashboard |
| :---: | :---: |
| _Pending: add `docs/screenshots/cart-placeholder.png` (Cart Screenshot)_ | _Pending: add `docs/screenshots/admin-placeholder.png` (Admin Screenshot)_ |
