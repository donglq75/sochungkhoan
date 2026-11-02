# Google Sheets sync setup

The Android app sends only recorded transactions and cash deposits/withdrawals. The in-app daily P/L metric is never sent to Google Sheets.

## One-time setup

1. Open the Google Sheet with ID `1HjOSX7PgHFJ3FgrWuoqGSue-TMEkJa3EuOsJUFlwvQI` using the Google account that owns it.
2. Open **Extensions → Apps Script**.
3. Replace the editor contents with `Code.gs` from this repository.
4. Change `SYNC_TOKEN` to a long random value of your own. Do not share it.
5. Save, then choose **Deploy → New deployment → Web app**.
6. Set **Execute as: Me** and **Who has access: Anyone**, then deploy and approve Google's permission prompt.
7. Copy the Web app URL ending in `/exec`.
8. In SoChungKhoan, open **Google Sheets**, paste the URL and the same token, save, then tap **Đồng bộ ngay**.

The endpoint checks the token before writing. Use a private token, and do not publish it in screenshots or messages.

## What gets written

- The app accepts 3–5 character stock tickers. The first cycle uses the ticker as the tab name; later cycles use `.V2`, `.V3`, etc. Existing `SSI. V2` is recognized as SSI cycle 2.
- Cash dividends are written to column G with the note `ct bằng tiền`.
- Bonus shares are written as zero-cost buy quantity with the note `CP thưởng`.
- Deposits and withdrawals dated 10/04/2026 or later go to the `Dash board` tab, in the transaction area beginning at row 9. Older cash events are excluded.
- The first sync records IDs for events already in the app as a baseline and does not append those old events. Later syncs append only new IDs. A hidden `_AppSync` tab persists IDs and pending row targets so retrying a partially completed write does not duplicate it.
- When a sell event leaves exactly zero shares in the active cycle, that tab is hidden (never deleted). A later buy creates the next version, e.g. `SSI.V3`. Additional buys while shares remain go to the active tab.
- New ticker tabs are cloned from the PC1 template; existing formulas and formatting are retained, transaction rows are cleared, and historical tabs are never overwritten. Summary formulas are user-owned and are not rewritten automatically.
