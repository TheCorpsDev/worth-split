<p align="center">
  <img src="apps/web/public/branding/logo.svg" width="88" height="88" alt="WorthSplit logo">
</p>

<h1 align="center">WorthSplit</h1>

<p align="center"><strong>Your money. Finally clear.</strong></p>

<p align="center"><strong>English</strong> · <a href="README.it.md">Italiano</a></p>

<p align="center">
  <img src="https://img.shields.io/badge/status-active-c6f24e?style=flat-square&labelColor=0f0f10" alt="Status: active">
  <img src="https://img.shields.io/badge/PWA-installable-c6f24e?style=flat-square&labelColor=0f0f10" alt="Installable PWA">
  <img src="https://img.shields.io/badge/use-personal-c6f24e?style=flat-square&labelColor=0f0f10" alt="Personal use">
</p>

WorthSplit is a personal, mobile-first and installable web app that splits your net worth into **buckets** and keeps track of where every euro sits. It is not a budgeting app: it focuses on balances, moves between buckets, the expenses that are coming and what your investments are worth today, with a clear overview on both phone and desktop.

> The app is available in English and Italian: each account chooses its language in Settings, and e-mails follow it. The screenshots show the Italian version.

<p align="center">
  <img src="docs/media/screenshots/dark-home.webp" width="250" alt="Home with net worth, this month's expenses and buckets">
  <img src="docs/media/screenshots/dark-distribute.webp" width="250" alt="Distributing a salary with a percentage template">
  <img src="docs/media/screenshots/dark-planned.webp" width="250" alt="This month's planned expenses with the amount still due">
</p>

## Why WorthSplit

Money has different purposes: day-to-day spending, an emergency fund, holidays, investments. WorthSplit keeps each one in its own bucket and always shows three things: how much you have, where it is, and how much is really left once the expenses you already expect are paid.

- Net worth you can read at a glance, with its split across buckets.
- Every move recorded in a history that is never rewritten.
- This month's planned expenses set aside in advance, bucket by bucket.
- Goals and investments followed next to the money you put in, without mixing the two.
- Private data, synced across devices, with no analytics and no ads.

## Features

### Home

- Net worth with its recent trend, the change this month and a composition bar.
- Monthly summary: what is still due and what is left **after** it.
- Bucket cards with balance, share of the total and a bar showing the part already committed to planned expenses, with what **remains** once they are paid. Without expenses this month, the card shows how close the goal is or what the investment is worth.
- Reminders for the buckets whose balance is due for an update.
- Drag-and-drop bucket ordering, touch included.
- On desktop: a grid view with quick transfer, latest operations and upcoming payments.

### Buckets and goals

- Seven types, each with its own icon and colour: spending, saving, **goal**, investment, pension fund, cash and other.
- **Goals** with a target amount and, if you like, a date: the progress, what is still missing and how much to set aside each month.
- **Bucket logo** (for example your bank's), with a colour suggested by the logo and a choice of background.
- **Institutions**: note the bank, the type of product and a reference for each bucket. The Institutions page groups buckets by bank and compares their sum with the balance you read in the bank's app. If they differ, **Align** corrects the bucket you choose, only after you confirm.
- **Protected** buckets: an extra confirmation before money leaves them, to avoid mistakes.
- Buckets can be left out of the total net worth.

### Moving money

- **Transfer** between two buckets with an on-screen keypad, 25%, 50% and All shortcuts, and both balances shown before and after.
- **Distribute** an income across several buckets by fixed amounts or percentages, with the assigned share and the remainder updated live. One tap assigns what is left, and you choose which bucket takes the odd cents.
- Saved distribution **templates**, applied in one tap (for example "Salary" or "13th-month pay").
- **Rebalance** buckets against the real bank balance: choose the order in which buckets absorb the difference and see, for each one, the balance before, after and the change.
- From a bucket's detail page: add to, subtract from or set its balance directly.

### Investments and pension funds

- **Market value** next to the balance: what you paid in, what it is worth today, and the gain or loss in euros and percent. The balance stays the money you paid in, and it is the only figure that counts in your net worth.
- **By hand**, for example for a pension fund: enter the value when you read it, and the chart compares it with what you paid in.
- **Automatic**, for ETFs and shares: add them by ISIN and the value follows market prices, refreshed every 15 minutes on weekdays.
- **Purchases** split across your securities by amount or percentage, with last time's split one tap away, and **cashback** kept apart from the money you pay in.
- A separate history of purchases, cashback and corrections, with shares and prices, filterable by security.
- Prices come from free public sources, about 15 minutes late. If one is missing, the last known value stays, with its date.

### Planned expenses

- Fixed or estimated amounts, recurring or one-off, grouped by category: subscriptions, instalments, one-off and other.
- Monthly, bimonthly, quarterly, half-yearly and yearly frequencies, due at the start, middle or end of the month or on a given day.
- Month-by-month view of what is open and what is already paid. The amount **due** is always what remains, and what has already been charged stays visible.
- Partial payments, corrections and reopening an expense already closed.
- An expense can be left out of the estimated total from a chosen month onwards.

### Operations and trends

- Full history with filters by operation type, month and bucket, plus search, paginated on desktop.
- **CSV export** of what the filters show, or of every operation, ready for Excel in Italian format.
- Trends over 6 months, 1 year or the whole history, with composition and change by **bucket, institution or type**, with or without the buckets left out of the total.
- **Income, expenses and what you saved**, for the period, month by month and one operation at a time. Moving money between buckets never counts, refunds lower your expenses, and you decide how to count an operation: money you already had, for example, is not income.

### Reminders

- **E-mail notifications** you turn on or off one by one: no updates for 7 days, planned expenses about to fall due, buckets to update. They never contain amounts.
- An **update schedule** for each bucket, from every month to once a year, with a reminder in the app as well.

### AI assistants

- Connect an assistant such as **Claude** and ask in plain words: “How much is left this month?”, “Can I afford a €1,200 laptop?”, “Am I on track for Japan?”.
- **Read-only**: it reads and simulates, and it can never move money or change anything. The figures are worked out by the server, the same way as on the screens.
- **Off until you create a key** in Settings, with your password. Each key is shown once, can expire and is revoked in one tap. Changing the password revokes them all.
- What the assistant reads reaches its provider: amounts, dates, names, operation notes and the shares you hold. Your e-mail address, account references and the descriptions of buckets and expenses never do.
- It works with programs that support remote MCP servers and can send a key; for Claude Code the command is ready to copy.

### Settings

- Profile with **photo**, name and password change.
- Buckets, planned expenses and templates managed from dedicated pages (a side drawer on desktop).
- Light, dark or automatic theme, and amounts hidden in one tap.
- Full **backup**, exported in plain form or encrypted on the device with AES-256-GCM, with a history of past exports. Importing shows what the file contains and compares it with the current data before replacing it.
- **Reset data**, partial (operations and balances) or total, protected by a confirmation word.

### Accounts and privacy

- Multiple accounts with fully separate finances and no public sign-up.
- The administrator creates accounts with name and role, either with an **e-mail invitation** (the user picks a password through a link valid for 7 days) or with a generated temporary password.
- Editing user data, changing roles, resending the invitation or a password link, disabling and deleting users. The administrator never sees other users' financial data.
- Forgotten password: a single-use e-mail link valid for one hour. An e-mail notice reports every password change or reset, and every new key for an AI assistant.
- Optional six-digit **PIN**, the same on all your devices: it covers the app when someone else picks up an unlocked phone or computer. It does not replace the password.
- Passwords and PINs hashed with Argon2id, sessions in HttpOnly cookies and links stored only as SHA-256 digests.

### Installable app

- PWA installable on iPhone and Android, with icon, launch screen and careful handling of safe areas (including the blur iOS 26 adds at the top).
- The app shell stays available offline; financial data is always read from the server, never from a local copy.
- A notice when a new version is ready, with one tap to update.

## Screenshots

### Phone

| Home | Buckets | Bucket detail |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-home.webp" width="240" alt="Home with net worth and this month's expenses"> | <img src="docs/media/screenshots/dark-home-buckets.webp" width="240" alt="Bucket cards with planned expenses, a goal and market values"> | <img src="docs/media/screenshots/dark-bucket.webp" width="240" alt="Bucket detail adding to the balance"> |

| Goal | Transfer | Operations |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-goal.webp" width="240" alt="Goal bucket with the progress towards a trip to Japan"> | <img src="docs/media/screenshots/dark-transfer.webp" width="240" alt="Transfer between two buckets with balances before and after"> | <img src="docs/media/screenshots/dark-operations.webp" width="240" alt="Operation history with filters"> |

| Automatic value | Purchase | Securities history |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-market-value.webp" width="240" alt="Market value of a bucket with ETFs priced automatically"> | <img src="docs/media/screenshots/dark-purchase.webp" width="240" alt="Splitting a purchase across the securities"> | <img src="docs/media/screenshots/dark-securities-history.webp" width="240" alt="History of purchases and cashback of the securities"> |

| Value by hand | Institutions | Trends |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-market-value-manual.webp" width="240" alt="Market value of a pension fund entered by hand, with its chart"> | <img src="docs/media/screenshots/dark-institutions.webp" width="240" alt="Buckets grouped by bank and compared with the bank balance"> | <img src="docs/media/screenshots/dark-trends.webp" width="240" alt="Net worth trend over one year"> |

| Settings | Notifications | App PIN |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-settings.webp" width="240" alt="Settings"> | <img src="docs/media/screenshots/dark-notifications.webp" width="240" alt="E-mail notifications"> | <img src="docs/media/screenshots/dark-pin.webp" width="240" alt="PIN screen"> |

| Light theme | Planned expenses (light) | Sign in |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/light-home.webp" width="240" alt="Home in the light theme"> | <img src="docs/media/screenshots/light-planned.webp" width="240" alt="Planned expenses in the light theme"> | <img src="docs/media/screenshots/dark-login.webp" width="240" alt="Sign-in page"> |

### Desktop

<img src="docs/media/screenshots/desktop-home.webp" alt="Desktop home with net worth, buckets, quick transfer and upcoming payments">

<p align="center">
  <img src="docs/media/screenshots/desktop-planned.webp" width="49%" alt="Planned expenses on desktop">
  <img src="docs/media/screenshots/desktop-trends.webp" width="49%" alt="Trends on desktop">
</p>

<sub>The screenshots show a demo account with fictitious people, banks and amounts.</sub>

## Principles

- **Precision first.** Amounts are handled as integer cents: no accidental rounding in any calculation.
- **A history you can trust.** Every correction becomes a new operation: history is never rewritten.
- **Atomic operations.** Transfers, distributions and rebalances either complete in full or do not happen; the server recomputes everything and never trusts client previews.
- **Mobile first.** A keypad for amounts, large touch targets, iPhone safe areas and dialogs designed around the on-screen keyboard.
- **Self-contained.** No trackers, remote fonts, ads or external services needed to run it. Automatic prices are optional: only the code of the security is sent out, never shares or amounts. AI assistants are optional too: your data reaches one only if you connect it with a key.

## Tech stack

React, TypeScript, Vite, Fastify, PostgreSQL, Docker Compose and PWA.

Local setup, build, tests, configuration and deployment are covered in the [technical guide](README.tecnico.md) (in Italian).

## License

Released under the [MIT](LICENSE) license. To report a vulnerability, follow [SECURITY.md](SECURITY.md).

---

WorthSplit is a personal project. Use it as an organisation tool: it is not financial advice.
