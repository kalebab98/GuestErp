# GuestCare mobile guest portal

This release is presentation-only. Printed QR codes, passwordless per-device
sessions, staff-managed portal data, Supabase policies, and Telegram delivery
remain unchanged. No migration or new environment variable is required.

## Mobile improvements

- Safe-area-aware header, navigation dock and sheet padding; solid four-tab dock
  with Home, Requests, Messages and Front Desk.
- Native language chooser with a narrow-screen layout; short translated search hint.
- Readable editable fields, larger touch controls, aligned/wrapping service tiles,
  Wi-Fi details, and request cards.
- Dynamic visual viewport handling for guest sheets and chat when the keyboard
  reduces available screen height. Pinch zoom is still allowed.
- Accessible dialog roles, Escape/focus handling, and scrollable request forms.
- Existing phone, WhatsApp, attachment, request and direct-chat workflows remain.

## Isolated QA (never uses the live database)

Install the Playwright browser engines on a development machine:

```powershell
npx playwright install chromium webkit
npx playwright test -c playwright.mobile.config.ts
$env:PLAYWRIGHT_MOBILE_WEBKIT = '1'
npx playwright test -c playwright.mobile.config.ts
Remove-Item Env:PLAYWRIGHT_MOBILE_WEBKIT
```

The Chromium suite covers 320, 375, 390 and 430 CSS-pixel portrait sizes, a
Pixel 7 viewport and landscape. The WebKit suite covers the iPhone profiles.
The tests run a dedicated loopback demo server, block external HTTP requests,
and cover QR entry, translation including RTL, contact options, navigation,
photo attachment, requests and messages. The keyboard test shrinks the viewport
while editing: it cannot reproduce the actual iOS keyboard, safe-area notches,
camera permissions, HEIC support, or Safari's browser chrome.

## Physical-device acceptance

On a real iPhone, open the permanent QR from Camera into regular Safari.
Check portrait and landscape, change English to Arabic/Chinese and back,
open the stay guide, copy Wi-Fi, open the front desk chooser (do not call
unless intended), type into a request and message, toggle the keyboard, and
attach a real camera/library picture. Safari versions may differ in which
photo formats they can decode; JPG/PNG are the fallback. For a test submission,
ask reception to use a vacant QA apartment and label it TEST ONLY, verify
the staff dashboard and Telegram, then cancel the ticket and check the QA stay
out. Do not change a real guest's stay.
