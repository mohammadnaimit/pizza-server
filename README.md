# Pizza Hub API

## Run locally

1. Install dependencies with `npm install`.
2. Create a `.env` file with `MONGODB_URI`, `BETTER_AUTH_URL`, and `BETTER_AUTH_SECRET`.
3. Use the same `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` as the client app. Never commit or share the secret.
4. Start the server with `npm run dev`.

The menu read routes are public. Adding a menu item requires a signed-in Vendor. A Vendor can edit or delete only their own items. The `/my-pizzas` route lists only that Vendor's items.

Signed-in Customers can place orders. Orders are saved with a `Pending` status; Vendors can accept or reject orders for their own menu items. Online payments are not processed. Customers and Vendors can view their own orders from their dashboards.

Older menu items without an owner stay visible but are read-only until assigned to a Vendor.
