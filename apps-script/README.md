# Ordering server: setup

The v2 site's ordering runs on a free Google Apps Script attached to a Google Sheet in the store's Google account (forrestgeneralstore@gmail.com). Square takes the payments. Nothing here costs money to run; Square charges per online sale.

Do these steps signed in to the **store's** Google account, so the Sheet, the emails and the data belong to the store.

## 1. Square (test mode first)

1. Sign in at https://developer.squareup.com with the store's Square account and create an application called "Forrest General website".
2. Open **Sandbox** and copy the **Sandbox access token** and the sandbox **Location ID** (Locations page).
3. Keep them out of email and chat. They go only into the script settings in step 3.

## 2. The Sheet and the script

1. Create a new Google Sheet called "Forrest General orders".
2. **Extensions → Apps Script**. Delete the starter code, paste in `Code.gs`.
3. Project Settings → tick "Show appsscript.json", then replace its contents with `appsscript.json`.
4. Run `setup` once (choose it at the top, press Run, accept the permissions). The Sheet gets these tabs:
   - **Products**: what can be ordered. A product shows on the website only when it has a price and `active` is TRUE.
   - **Orders**, **Vouchers**, **Club**: filled in by the website. Don't edit codes or tokens.
   - **Settings**: hours, closed days, notice days, voucher amounts. Each row says what it does.
   - **Log**: errors and actions, for troubleshooting.
5. Back in the Sheet, reload, then in Apps Script run `setStaffPinPrompt` and choose a 6 to 10 digit PIN for the staff page.

## 3. Script settings (secrets)

Apps Script → Project Settings → Script properties → add:

| Property | Value |
| --- | --- |
| `SQUARE_ENV` | `sandbox` (change to `production` at launch) |
| `SQUARE_TOKEN` | the Square access token |
| `SQUARE_LOCATION_ID` | the Square location ID |
| `SITE_URL` | `https://skunkworks-aus.github.io/forrest-general-store/` (`https://forrestgeneralstore.au/` once the domain is pointed at the site) |

## 4. Publish the script

1. Deploy → New deployment → type **Web app**. Execute as **Me**, access **Anyone**.
2. Copy the web app URL (ends in `/exec`).
3. Put it in `assets/config.js` as `window.FGS_API_URL`.
4. Run `installTriggers` once. It checks Square every 10 minutes for payments that came in after the customer closed the page, and clears unpaid orders after a day.

After any change to `Code.gs`: Deploy → Manage deployments → edit → Version: New version. The URL stays the same.

## How an order flows

1. Customer picks items, a pick-up date and time, and pays on Square's checkout page.
2. Square sends them back to `order-received.html`, which asks the script to check Square. The order becomes **Paid** (catering, cakes, hampers), **Confirmed** (picnic packs) or **Issued** (vouchers, emailed as a PDF).
3. Staff get an email and see it under Requests on `staff.html`. **Approve** emails the customer; **Decline and refund** refunds the full amount through Square and emails them.
4. On the day: Mark ready (emails the customer), then Collected or Not collected.

## Limits to know

- Gmail on a free account sends about 100 emails a day. The staff page shows how many are left. Each order uses about three. If the store gets near that, move email to Brevo's free plan (300 a day) or Google Workspace.
- Apps Script can be slow to answer the first request after a quiet spell (a few seconds).
- Square's webhooks can't be used with Apps Script, so payments are checked by asking Square directly instead (on the order page, and every 10 minutes).

## Testing without accounts

`tests/` runs this same `Code.gs` on your computer with stand-ins for Google and Square:

```
TZ=Australia/Melbourne node --test tests/backend.test.js
node tests/server.js        # then open http://localhost:8080/ (staff PIN 246810)
python3 tests/e2e.py        # with the server running; needs Playwright
```
