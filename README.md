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

## Tape lengths and pricing

When logging successful tapes, the portal opens **Tape lengths**. Enter the
individual finished recording length in hours, minutes and seconds, or select
**Read length from video file(s)** and choose the final video on this computer
or mapped NAS. If a single tape was digitized into multiple parts, choose
all of its final video files together; their metadata durations are summed.
The browser reads supported video metadata locally and saves only the length
(whole seconds, rounded down). Video contents and filenames are not uploaded.
If the browser cannot read the metadata, enter the duration manually.

Each tape is billed independently using its saved first-hour and additional-hour
rates. A first hour is charged for every successful non-empty tape. The next
hour starts at 11 full minutes past each hour; with the default $20/$10 rates:

| Actual recording length | Billable hours | Price |
|---|---:|---:|
| 0:45:00 | 1 | $20 |
| 1:10:00 | 1 | $20 |
| 1:10:59 | 1 | $20 |
| 1:11:00 | 2 | $30 |
| 2:10:59 | 2 | $30 |
| 2:11:00 | 3 | $40 |

Calculated price is unavailable until all successful media have the necessary
rates and all successful tapes have lengths. Unable-to-digitize tapes never
need a length for billing. Saving lengths updates the calculated estimate;
the administrator chooses **Use calculated price** to update the saved order
total. Existing paid amounts, completed orders, and manual prices are unchanged.

The server automatically adds a nullable `duration_seconds` column on startup.
Older recordings with only whole-minute values remain readable; review their
actual video durations if accuracy near a billing boundary matters. No new
Neon database or manual migration is needed. Run `npm test` for the calculation
and logging checks.

## Automatic tape-file logging (recommended)

Open a client order and choose **Select tape files** in the Tape files section.
Select all the finished video files for that order (one final video per
physical tape). The portal reads the filename and video duration locally,
then automatically logs the tape as digitized with its measured whole-second
length. There is no need to enter a starting count or type the length manually.
The digitizing suite's filenames are recognized (e.g. Client_VHS_123.mp4);
unknown formats use Tape (unspecified) and can be corrected in Individual item
corrections. The optional file logging settings can specify a format.
If a physical tape has multiple video parts, use the manual length tool to
measure those parts together rather than importing each part as a separate tape.

The videos themselves are not uploaded or stored in Neon. Only filename,
file size, format and duration are submitted. Unsupported/unreadable videos
are reported without creating a successful tape record. The same filename
within the same order cannot be imported twice (case-insensitive); a changed
file with the same name is reported for review. A renamed video cannot be
identified as the same content by filename alone, so only select final files.
Compatible existing unnamed tape records are filled rather than duplicated.
Ambiguous older entries are flagged for review; use the format option or
an administrator's explicit Add as new tapes option only when appropriate.
Manual logging is still available for failed digitizations and exceptions.

The 1:10:59 / 1:11:00 pricing cutoff remains unchanged. Applying calculated
charges is still an administrator action. A startup migration adds the
filename identity and size columns plus a unique per-order filename index.
The existing Neon database, prior records, manual prices and payments are
retained. No new database or video-storage credentials are needed.
