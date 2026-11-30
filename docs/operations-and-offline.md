# Nexora operations and offline rollout

This branch lays the database and offline foundations for Phases 1, 2 and 4. Phase 3 customer QR ordering, public digital menu, loyalty and reservations is intentionally excluded.

## Included in this foundation
- Dining areas and structured tables with service states.
- Kitchen/bar preparation tickets and item-level preparation states. Product category names route drinks to the bar and other products to the kitchen.
- Ingredients, recipes, recipe ingredients and ingredient movement ledger.
- Suppliers, purchase orders, receiving quantities and supplier records.
- Staff shift records, cash sessions and cash movements.
- Atomic, idempotent order creation and atomic partial-payment recording.
- IndexedDB catalogue cache and pending-order outbox for offline POS.
- PWA shell caching so a previously loaded app can reopen without a connection.

## Required deployment steps
1. Apply the new SQL migration in Supabase before deploying the application.
2. Rebuild and deploy the frontend so the service worker and manifest are published.
3. Open Nexora while online and sign in once on each POS device. The browser must cache the app shell and catalogue before the first outage.
4. Test on a dedicated staging venue/device before production.

## Offline behavior and limits
- The POS can use the last successfully cached product catalogue and locally queue new orders.
- Queued orders carry a client-generated UUID. The database unique key and idempotent RPC make retries safe.
- Offline orders are visibly marked pending synchronization; they are not represented as server-confirmed until replay succeeds.
- Payment provider confirmation, live stock validation, multi-device real-time updates and server reports require connectivity. Do not treat an offline-entered mobile-money reference as provider-confirmed.
- This browser-based offline mode is per device/browser profile. For a multi-terminal venue, use a local LAN edge server or designate one primary POS terminal if terminals must share orders while the internet is down.
- Cached catalogues can become stale. The UI must show the last sync time and staff should verify availability/prices after reconnection.

## Migration safety
The migration is additive. Existing orders, products, payments and inventory history are retained. Review and apply it to a staging database first. Back up production before applying.
