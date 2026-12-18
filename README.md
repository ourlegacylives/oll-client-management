# OLL Client Management
A shared web application for client and order management. Node.js 20+ and PostgreSQL (e.g. Neon) required. No R2 or NAS credentials required.

1. Create a private PostgreSQL database and obtain its connection string.
2. Run `npm install`.
3. Set environment variables DATABASE_URL, SESSION_SECRET (random 32+ characters), ADMIN_EMAIL, ADMIN_PASSWORD (12+ characters). Never commit these values. Start with `npm start`.
4. Open http://localhost:3000. For access from other computers, deploy to a Node-capable host with HTTPS, set HTTPS=1, and use the host URL. Do not expose the development HTTP server publicly. Netlify static hosting alone cannot run this server.
5. Sign in as admin, create staff accounts, add clients/orders, and log media. Remove ADMIN_PASSWORD from environment after bootstrap. Existing admin password is not overwritten on restart.

Admin sees contact/financial details; staff sees client names, orders and media progress. Staff can update media status. NAS path is informational only. No automatic digitizer integration yet. Progress measures digitized items, not total workflow completion. Audit records recent changes. Back up database regularly. Use fictional data until security and multi-user behavior are tested. Client editing and payment history are available to administrators. There is no account reset/deactivation UI or automatic live refresh. Refresh page for changes by other stations. Avoid putting sensitive client information in media notes (visible to staff). Dependencies and live database integration have not been tested in this environment.

## Client status
Client status is independent of orders. Existing and new clients default to Current; administrators can mark Finished or Current on the client profile. Existing orders and payments are unchanged.

## Digitizing integration
Administrators can map each client to an existing NAS folder by entering its single folder name in the client profile. Names are unique case-insensitively. The authenticated digitizing API exposes only client ID, name, status and folder mapping and allocates a unique global file sequence. No NAS access or R2 credentials are needed on Render. File transfers are not enabled.

## Logging media and unsuccessful digitizations

Open a client order and choose **Log items** next to the media format. Enter
the number successfully digitized and the number unable to digitize since the
last log, then save. Both counts accumulate; no starting inventory is required.
Tapes are recorded individually as VHS, VHS-C, Video8, Hi8 or MiniDV. Use
Tape (unspecified) when the format is unknown. Existing generic Tape, CD and
DVD records are preserved; their format is not guessed or changed.

Unable to digitize is separate from Issue (work needing attention). These items
remain visible in the order and audit history and are excluded from calculated
media charges. Existing saved/manual prices and payments are not automatically
changed. Administrators can use **Correct existing totals** or individual item
corrections. Previously processed or reviewed items cannot be undone using
bulk totals.

To update an existing deployment, replace the project files (including the new
`media-progress.mjs`) and deploy with the same database and environment
variables. No new database, data reset, or manual migration is required.
Existing Issue records are not automatically relabeled; edit an individual item if you need to mark it unable to digitize. Run `npm test` to check the quantity planning and frontend logging logic.
