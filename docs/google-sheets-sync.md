# Google Sheets sync setup

The Android app sends only recorded transactions and cash deposits/withdrawals. The in-app daily P/L metric is never sent to Google Sheets.

## One-time setup

1. Open the Google Sheet using the Google account that owns it.
2. Open **Extensions → Apps Script**.
3. Replace the editor contents with `Code.gs` from this repository.
4. Change `SYNC_TOKEN` to a long random value of your own. Do not share it.
5. Save, then choose **Deploy → New deployment → Web app**.
6. Set **Execute as: Me** and **Who has access: Anyone**, then deploy and approve Google's permission prompt.
7. Copy the Web app URL ending in `/exec`.
8. In SoChungKhoan, open **Google Sheets**, paste the URL and the same token, save, then tap **Đồng bộ ngay**.

The endpoint checks the token before writing. Use a private token, and do not publish it in screenshots or messages.

## What gets written

- The app accepts 3–5 character stock tickers. The first investment cycle uses the ticker as the tab name; later cycles use `.V2`, `.V3`, etc. Existing names such as `SSI. V2` (with a space) are recognized as cycle 2.
- Additional buys while a cycle still has shares are written to its active tab. A partial sale remains in the same tab.
- When a recorded sale brings the cycle's remaining quantity to exactly zero, that cycle tab is hidden, never deleted. A later buy creates the next numbered cycle. Historical tabs and their contents remain intact.
- A sale larger than the shares held in the active cycle is rejected. A tab is not hidden if the sale write fails.
- New ticker tabs are cloned from the PC1 template; transaction rows are cleared while formatting and row formulas are retained. Existing tabs are reused where appropriate; old cycle tabs are not overwritten.
- Cash dividends are written to column G with the note `ct bằng tiền`.
- Bonus shares are written as zero-cost buy quantity with the note `CP thưởng`.
- Deposits and withdrawals dated 10/04/2026 or later go to the `Dash board` tab, in the transaction area beginning at row 9. Older cash events are excluded.
- The first sync records IDs for events already in the app as a baseline and does not append those old events. Later syncs append only new IDs. A hidden `_AppSync` tab persists IDs and pending row targets so retrying a partially completed write does not duplicate it.
- Summary formulas are user-owned and are not rewritten automatically.

## Required cycle test

Before deploying to a live workbook, test this sequence on a separate copy: buy → buy more → sell partially → sell all (old tab becomes hidden) → buy again (new `.V2` tab) → buy more in `.V2`. Also verify overselling is rejected and a failed write does not hide the active tab.
