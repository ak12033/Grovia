# 🛒 Grovia

**A full-stack grocery delivery platform** with a customer storefront, an admin panel, and a delivery partner dashboard, built on PostgreSQL, Express, React and Node.js.

### 🔗 Live site: [grovia-73jg.vercel.app](https://grovia-73jg.vercel.app/)

---

## Table of Contents

1. [Features](#features)
2. [How an Order Works](#how-an-order-works)
3. [Tech Stack](#tech-stack)
4. [Project Structure](#project-structure)
5. [Getting Started](#getting-started)
6. [Environment Variables](#environment-variables)
7. [Stripe Webhook](#stripe-webhook)
8. [Background Jobs](#background-jobs)
9. [Database Schema](#database-schema)
10. [API Reference](#api-reference)
11. [License](#license)

---

## Features

### Customer storefront

- Browse, search, filter and sort products by category, price and availability
- Flash deals ranked by the biggest discounts
- Shopping cart and multi-step checkout
- Pay by card (Stripe) or cash on delivery
- Saved delivery addresses with browser geolocation
- Order history, status timeline and live rider location on a map

### Admin panel

- Dashboard with order, customer, product and delivery partner totals
- Add and edit products, upload images and manage stock
- View all orders and update their status
- Create, edit and deactivate delivery partners
- Assign a delivery partner to an order manually

### Delivery partner dashboard

- Separate login for delivery partners
- Active and completed deliveries
- Live location sharing during a delivery
- Delivery confirmation with the customer's 6-digit OTP
- Cancel a delivery with a reason

### Platform

- JWT authentication with separate customer, admin and delivery partner access
- Automatic delivery partner assignment
- Automatic stock restore and Stripe refund when a paid card order is cancelled
- Low stock alerts and monthly offer emails

---

## How an Order Works

1. **Order placed.** Cash orders reserve stock immediately. Card orders are confirmed, and stock is reduced, once Stripe reports the payment.
2. **Partner assigned.** An admin assigns a delivery partner, or the system assigns a free one after 5 minutes.
3. **Out for delivery.** The partner updates the status and shares their location, which the customer follows on a map.
4. **Delivered.** The customer gives the partner their OTP to complete the order.

If an order is cancelled, its stock is restored and any card payment is refunded in full.

---

## Tech Stack

| Area            | Technologies                                                     |
| --------------- | ---------------------------------------------------------------- |
| Frontend        | React 19, TypeScript, Vite, React Router, Tailwind CSS, Axios     |
| Maps            | Leaflet, React Leaflet, OpenStreetMap                            |
| Backend         | Node.js, Express 5, TypeScript                                   |
| Database        | PostgreSQL on Neon, Prisma ORM                                   |
| Authentication  | JSON Web Tokens, bcrypt                                          |
| Payments        | Stripe Checkout                                                  |
| Background jobs | Inngest                                                          |
| Images          | Cloudinary                                                       |
| Email           | Nodemailer with Brevo SMTP                                       |
| Hosting         | Vercel                                                           |

---

## Project Structure

```text
Grovia/
├── client/                  # React frontend
│   ├── src/
│   │   ├── assets/          # Images and static data
│   │   ├── components/      # Reusable UI components
│   │   ├── config/          # Axios instance
│   │   ├── context/         # Auth and cart state
│   │   ├── pages/           # Store, admin/ and delivery/ pages
│   │   ├── types/           # Shared TypeScript types
│   │   └── App.tsx          # Routes
│   └── package.json
│
├── server/                  # Express backend
│   ├── config/              # Prisma, Cloudinary and email setup
│   ├── controllers/         # Request handlers and Stripe webhook
│   ├── inngest/             # Background jobs
│   ├── middleware/          # Customer, admin and partner guards
│   ├── prisma/              # Database schema
│   ├── routes/              # API routes
│   ├── utils/               # Stock and refund helpers
│   ├── seed.ts              # Sample products
│   ├── server.ts            # Entry point
│   └── package.json
│
└── readme.md
```

---

## Getting Started

### Prerequisites

- Node.js 20.19+ or 22.12+
- A [Neon](https://neon.tech) PostgreSQL database (the server uses Prisma's Neon adapter)
- A [Stripe](https://stripe.com) account for card payments
- A [Cloudinary](https://cloudinary.com) account for product images
- An [Inngest](https://www.inngest.com) account for background jobs
- A [Brevo](https://www.brevo.com) account for emails

### 1. Clone the repository

```bash
git clone https://github.com/ak12033/Grovia.git
cd Grovia
```

### 2. Set up the server

```bash
cd server
npm install
```

Create `server/.env` using the [environment variables](#environment-variables) below, then set up the database and start the server:

```bash
npx prisma generate
npx prisma db push
npm run server
```

To load sample products, run the command below. **It deletes all existing products first.**

```bash
npm run seed
```

### 3. Set up the client

In a second terminal, from the project root:

```bash
cd client
npm install
```

Create `client/.env` using the variables below, then start the app:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

### 4. Open the admin and delivery pages

| Page               | Path              | Access                                                          |
| ------------------ | ----------------- | --------------------------------------------------------------- |
| Admin panel        | `/admin`          | Register with an email listed in `ADMIN_EMAILS`                 |
| Delivery dashboard | `/delivery/login` | Log in with a partner account created in the admin panel        |

---

## Environment Variables

### `server/.env`

| Variable                | Description                                                      |
| ----------------------- | ---------------------------------------------------------------- |
| `DATABASE_URL`          | Neon PostgreSQL connection string                                |
| `JWT_SECRET`            | Long random string used to sign login tokens                     |
| `ADMIN_EMAILS`          | Comma-separated emails that get admin access                     |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name                                            |
| `CLOUDINARY_API_KEY`    | Cloudinary API key                                               |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret                                            |
| `STRIPE_SECRET_KEY`     | Stripe secret key                                                |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the [Stripe webhook](#stripe-webhook)          |
| `INNGEST_EVENT_KEY`     | Inngest event key                                                |
| `INNGEST_SIGNING_KEY`   | Inngest signing key                                              |
| `SENDER_EMAIL`          | Address that emails are sent from                                |
| `SMTP_USER`             | Brevo SMTP login                                                 |
| `SMTP_PASS`             | Brevo SMTP password                                              |
| `CLIENT_URL`            | Site URL used in emails (default: `http://localhost:5173`)       |
| `PORT`                  | Server port (default: `5000`)                                    |

### `client/.env`

| Variable               | Description                                                       |
| ---------------------- | ----------------------------------------------------------------- |
| `VITE_BASE_URL`        | API base URL, for example `http://localhost:5000/api`             |
| `VITE_CURRENCY_SYMBOL` | Currency symbol shown next to prices, for example `$`             |

Never commit `.env` files.

---

## Stripe Webhook

Card orders are only confirmed through the webhook. In Stripe, add an endpoint for `/api/stripe` on your server with these events:

| Event                        | Result                                          |
| ---------------------------- | ----------------------------------------------- |
| `payment_intent.succeeded`   | Marks the order as paid and reduces stock       |
| `payment_intent.canceled`    | Removes the unpaid order                        |
| `checkout.session.expired`   | Removes an order abandoned at checkout          |

For local testing, forward events with the [Stripe CLI](https://docs.stripe.com/stripe-cli) and use the signing secret it prints as `STRIPE_WEBHOOK_SECRET`:

```bash
stripe listen --forward-to localhost:5000/api/stripe
```

---

## Background Jobs

Jobs run on Inngest and are served from `/api/inngest`.

| Job                 | Runs when                    | What it does                                                                                    |
| ------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `autoAssignRider`   | An order is placed           | Waits 5 minutes, then assigns a free partner. Retries every 5 minutes for about 12 hours if all are busy |
| `checkLowStock`     | An order reduces stock       | Emails the admins when a product has fewer than 10 units left                                   |
| `sendMonthlyOffers` | 1st of each month, 10:00 UTC | Emails featured products to all customers                                                       |

---

## Database Schema

Defined in [`server/prisma/schema.prisma`](server/prisma/schema.prisma).

| Model             | Description                                                        |
| ----------------- | ------------------------------------------------------------------ |
| `User`            | Customer accounts                                                  |
| `Address`         | Saved delivery addresses with coordinates                          |
| `Product`         | Catalog items with price, category and stock                       |
| `Order`           | Items, totals, payment, status history, OTP and live location      |
| `DeliveryPartner` | Delivery partner accounts                                          |

---

## API Reference

Protected routes need an `Authorization: Bearer <token>` header.

### Authentication

| Method | Endpoint              | Access | Description               |
| ------ | --------------------- | ------ | ------------------------- |
| `POST` | `/api/auth/register`  | Public | Create a customer account |
| `POST` | `/api/auth/login`     | Public | Log in as a customer      |
| `POST` | `/api/delivery/login` | Public | Log in as a partner       |

### Products

| Method   | Endpoint                    | Access | Description                              |
| -------- | --------------------------- | ------ | ---------------------------------------- |
| `GET`    | `/api/products`             | Public | List products with filters and sorting   |
| `GET`    | `/api/products/flash-deals` | Public | Get the most discounted products         |
| `GET`    | `/api/products/:id`         | Public | Get one product                          |
| `POST`   | `/api/products`             | Admin  | Create a product                         |
| `PUT`    | `/api/products/:id`         | Admin  | Update a product                         |
| `DELETE` | `/api/products/:id`         | Admin  | Mark a product as out of stock           |
| `POST`   | `/api/upload`               | Admin  | Upload a product image                   |

### Addresses

| Method   | Endpoint             | Access   | Description          |
| -------- | -------------------- | -------- | -------------------- |
| `GET`    | `/api/addresses`     | Customer | List saved addresses |
| `POST`   | `/api/addresses`     | Customer | Add an address       |
| `PUT`    | `/api/addresses/:id` | Customer | Update an address    |
| `DELETE` | `/api/addresses/:id` | Customer | Delete an address    |

### Orders

| Method | Endpoint                   | Access   | Description                  |
| ------ | -------------------------- | -------- | ---------------------------- |
| `POST` | `/api/orders`              | Customer | Place an order               |
| `GET`  | `/api/orders`              | Customer | List your orders             |
| `GET`  | `/api/orders/:id`          | Customer | Get one of your orders       |
| `GET`  | `/api/orders/:id/location` | Customer | Get the live rider location  |
| `GET`  | `/api/orders/all`          | Admin    | List all orders              |
| `PUT`  | `/api/orders/:id/status`   | Admin    | Update an order's status     |

### Deliveries

| Method | Endpoint                                   | Access  | Description                          |
| ------ | ------------------------------------------ | ------- | ------------------------------------ |
| `GET`  | `/api/delivery/my-deliveries`              | Partner | List assigned deliveries             |
| `GET`  | `/api/delivery/my-deliveries/:id`          | Partner | Get one delivery                     |
| `PUT`  | `/api/delivery/my-deliveries/:id/status`   | Partner | Set as packed or out for delivery    |
| `PUT`  | `/api/delivery/my-deliveries/:id/location` | Partner | Share live location                  |
| `PUT`  | `/api/delivery/my-deliveries/:id/complete` | Partner | Complete a delivery with the OTP     |
| `PUT`  | `/api/delivery/my-deliveries/:id/cancel`   | Partner | Cancel a delivery with a reason      |

### Admin

| Method | Endpoint                           | Access | Description                  |
| ------ | ---------------------------------- | ------ | ---------------------------- |
| `GET`  | `/api/admin/stats`                 | Admin  | Get dashboard statistics     |
| `GET`  | `/api/admin/delivery-partners`     | Admin  | List delivery partners       |
| `POST` | `/api/admin/delivery-partners`     | Admin  | Create a delivery partner    |
| `PUT`  | `/api/admin/delivery-partners/:id` | Admin  | Update a delivery partner    |
| `PUT`  | `/api/admin/orders/:id/assign`     | Admin  | Assign a partner to an order |

---

## License

This project is open source and available for learning purposes.
