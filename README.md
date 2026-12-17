# OLL Client Management
A first-version shared web application. Node.js 20+ and PostgreSQL (e.g. Neon) required. No R2 or NAS credentials required.

1. Create a private PostgreSQL database and obtain its connection string.
2. Run `npm install`.
3. Set environment variables DATABASE_URL, SESSION_SECRET (random 32+ characters), ADMIN_EMAIL, ADMIN_PASSWORD (12+ characters). Never commit these values. Start with `npm start`.
4. Open http://localhost:3000. For access from other computers, deploy to a Node-capable host with HTTPS, set HTTPS=1, and use the host URL. Do not expose the development HTTP server publicly. Netlify static hosting alone cannot run this server.
5. Sign in as admin, create staff accounts, add clients/orders/media. Remove ADMIN_PASSWORD from environment after bootstrap. Existing admin password is not overwritten on restart.

Admin sees contact/financial details; staff sees client names, orders and media progress. Staff can update media status. NAS path is informational only. No automatic digitizer integration yet. Progress measures digitized items, not total workflow completion. Audit records recent changes. Back up database regularly. Use fictional data until security and multi-user behavior are tested. No account reset/deactivation UI, client editing, payment ledger, or live refresh in this MVP. Refresh page for changes by other stations. Avoid putting sensitive client information in media notes (visible to staff). Dependencies and live database integration have not been tested in this environment.

## Client status
Client status is independent of orders. Existing and new clients default to Current; administrators can mark Finished or Current on the client profile. Existing orders and payments are unchanged.

## Digitizing integration
Administrators can map each client to an existing NAS folder by entering its single folder name in the client profile. Names are unique case-insensitively. The authenticated digitizing API exposes only client ID, name, status and folder mapping and allocates a unique global file sequence. No NAS access or R2 credentials are needed on Render. File transfers are not enabled.
