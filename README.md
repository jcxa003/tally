# Tally

A money manager that runs on your Windows laptop and Android phone. It has:

- A daily calendar
- Categories and monthly budgets
- Savings goals and net worth
- Multiple currencies, repeating entries and merchant rules
- Custom themes
- CSV and Excel export

It syncs through **your own Google Drive**. There is no company server and no account to create.

---

## 1. Put Tally online (one time, about 10 minutes)

Tally is a web app. It needs a free HTTPS address so both your devices can install it. GitHub Pages is the simplest free option.

1. Create a free account at **github.com** (skip this if you have one).
2. Click **+** (top right), then **New repository**.
   - Name it `tally`.
   - Set it to **Public**. Free GitHub Pages needs a public repository. Only the app's code is public. **Your money data never goes here**; it stays in your Google Drive.
   - Click **Create repository**.
3. On the new repo page, click **uploading an existing file**.
4. Drag in **everything inside this folder**: `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, and the `js`, `icons` and `apps-script` folders. Then click **Commit changes**.
5. Go to **Settings**, then **Pages**. Under **Source**, choose **Deploy from a branch**. Pick **main** and **/ (root)**, then click **Save**.
6. After a minute or two your app is live at `https://YOUR-USERNAME.github.io/tally/`.

Alternative: on **app.netlify.com/drop**, drag the whole folder in and sign up so the address stays.

## 2. Install it

- **Windows laptop:** open the address in Edge or Chrome. Click the install icon in the address bar (or menu, then Apps, then Install Tally). It then opens in its own window and works offline.
- **Android phone:** open the address in Chrome. Tap ⋮, then **Add to Home screen**, then **Install**.

## 3. First run

1. On the laptop, choose **Import from Money Manager** and pick your `.sqlite` backup.
2. Go to **Settings**, then **Google Drive sync**, and follow the three steps. You'll paste a script into Google Apps Script and publish it.
3. Still in sync settings, tap **Link another device**, then **Copy setup link**. Send the link to yourself and open it on your phone. The phone fills itself in.
4. To log spending automatically, follow **Settings**, then **Bank notifications**. This uses MacroDroid on your phone.

## What's new in 1.3.11

- **Laptop and phone images are independent:** removing the laptop banner (or background) means no banner on the laptop. It no longer borrows the phone's, and the other way round.
- **Synced appearance changes show straight away** on the other device, without restarting Tally.
- **Settings sync one by one:** each setting, and each part of the theme, keeps its own "last changed" time. A change on one device no longer undoes a different change made on another. Update every device to 1.3.11 for this to work fully.

## What's new in 1.3.10

- **Fixed:** the Appearance page could fail to load after an update. The update system could mix old and new files, so a newly chosen theme (like Charcoal) wasn't recognised. Now each version is downloaded as one complete set and never mixed, an unrecognised theme falls back safely, and if a page ever fails to draw, it shows "This page couldn't load" with an **Update and reload** button instead of a blank screen.

## What's new in 1.3.9

- **New neutral themes:** **Charcoal** (dark: near-black background, dark grey cards, light grey buttons) and **Paper** (light: white and soft greys with black buttons). Both keep green and red for income and spending. Paper replaces the pure Black & white theme.
- **Updates reach the phone reliably:** Tally now checks for a new version whenever it comes back to the front, not only when started fresh, and installs it straight away if no panel is open. "Check for updates" in Settings, then Calendar & app, now waits for the download and shows your version.
- The Android bar under the app is now neutral dark (#121212).

## What's new in 1.3.8

- **Black & white theme** (Settings, then Appearance): black text on white, no colour in the interface, strong outlines, and + / − marking income and spending instead of green and red. Chart category colours are kept so categories can be told apart.

## What's new in 1.3.7

- **Fixed on phones:** a long category name in the donut legend made the page wider than the screen. That pushed the amounts off the right edge and made the phone zoom out, so the bottom bar slid partly off screen. Long names are now shortened with "…", nothing can be wider than the screen, and the bottom bar stays fully visible while scrolling.

## What's new in 1.3.6

- **Separate laptop and phone banners:** the banner is about 10:1 on a laptop and about 2.4:1 on a phone, so each now has its own crop and text shade (Settings, then Appearance, then Banner). **Crop the same photo for phone** reuses your laptop banner's photo, so you only adjust the framing. If you only set one, it's used on both.

## What's new in 1.3.5

- **Stats bars open a panel:** tapping a bar in Last 6 months or Cash flow opens "Month at a glance" for that month (totals, categories, biggest spends), with its own arrows. The Stats page stays where it was.
- **Stats header no longer jumps:** the arrows, the "This month" button and both switches keep the same place and size for every month, in Year view, and for Spending or Income.
- **Budgets with only some categories:** the summary on Plan now counts only spending in budgeted categories against their limits. Spending elsewhere is shown separately as "not budgeted". An overall budget still counts everything.

## What's new in 1.3.4

- **Accounts tab tidied:**
  - The header has just **Check** and **Add**.
  - "Show archived" is a link under the list, shown only when you have archived accounts.
  - The balance check card is more compact.
- **Deleting accounts:** tap an account to open it, then use **Delete**. You can archive it or delete it with its entries, and Undo works for both. Archive is there too.
- **Swipe on the Calendar (phone):** swipe left or right to change month in Day view, or year in Month view.

## What's new in 1.3.3

- **Budgets on Plan:** the big number can show what's left or what's spent. Tap the number, or use the Left / Spent switch. Your choice is remembered.

## What's new in 1.3.2

- **Calendar header stays still:** Day, Month and Year now share one layout. On phones the switch has its own full-width line, and the arrows and totals stay in the same place in every view.

## What's new in 1.3.1

- **Category panel:** tapping a bar in "Any category, month by month" (or a category anywhere) opens a panel with that category's entries for that month. Inside it you can tap other bars, use the arrows, or switch to the whole year. Closing it leaves everything where it was.
- **Stats has its own month:** browsing Stats no longer moves the Calendar. When you're on another month, a **Back to this month** button appears.

## What's new in 1.3

- **Calendar tab** (was Daily) with **Day / Month / Year**:
  - **Day:** the month calendar as before, with a list toggle.
  - **Month:** the year's 12 months, coloured by spending. Pick one to see it week by week, with its top categories.
  - **Year:** each year with a small month-by-month spending chart. Tap a month or week to zoom in.
- **Stats:**
  - Remembers Bars or Donut.
  - A new **Any category, month by month** card shows 12 months for any category or subcategory.
  - The Categories page has a 📊 button on each category.
- **Budgets:** managed only on Plan. Stats shows the month's budget inside the Total spending tile.
- **Alerts & reminders** in Settings: budget alerts on/off, warn at 70/80/90%, system notifications, and the monthly balance check reminder. The budget editor shows alerts at the top.
- **Appearance:** one theme picker; the theme you pick is the one you get.
- **Fixed:** deleting a category no longer sends you back to the main Settings page.

## What's new in 1.2.1

- **Fixed:** on the phone, scrolling across the categories in the add form could open the category editor. Now only a deliberate long-press (finger held still for about half a second) opens it.
- **Back to Money Manager:** Settings, then Export & backup, then **Back to Money Manager**. Pick one of your Money Manager backups as a template, and Tally writes your accounts, categories, currencies and transactions into a copy you can restore in Money Manager. Photos, tags and app settings from the template are kept.
- **Phone bottom bar:** the Android navigation bar under the app is now dark instead of bright blue. Android reads this colour when the app is installed, so it can't follow each theme. It updates by itself within a few days.

## What's new in 1.2

- **Budgets have a home:** they're the first section of the **Plan** tab, with this month's progress for each category. Stats still shows the overall budget.
- **Rollover:** tick "Roll over" on any budget. Unspent money carries into next month, and overspending comes off it.
- **Alerts:** a notice when a budget reaches 80% and when it goes over. You can turn on system notifications in the budgets editor.
- **Split transactions:** in the add form, tap **✂️ Split** to spread one payment over several categories. Leave one part empty and it takes the rest.
- **Monthly balance check:** on **Accounts**, tap **Check balances** and type what each bank app shows. Gaps are fixed with a balance correction, which doesn't count as spending. A reminder appears when accounts haven't been checked for a month.
- **Stats layout:** cards line up in even rows on the laptop, so there are no empty gaps.

## What's new in 1.1

- **Daily page fits one screen** on laptop and phone. The day's list scrolls inside its own panel. Double-click a day (laptop) to add an entry on it.
- **Banner and background editor:** crop by dragging, zoom, rotate, adjust brightness/contrast/saturation/blur, and set the banner's text shade, with live laptop and phone previews. Laptop and phone backgrounds can be set separately.
- **Stats:**
  - Month and year views and summary tiles
  - Bars or donut chart by category
  - Spending pace against last month
  - Monthly trend and cash flow, with values always shown
  - Budgets edited right there
- **Plan tab** (formerly Goals):
  - Net worth goal with your recent pace, an expected finish date and how much you need per month
  - Savings goals
  - Bills & repeating entries
- **Add form:**
  - Create and edit categories, subcategories and accounts without leaving it
  - Type sums like `12.50+3`
  - Recent quick-fill chips and Today/Yesterday buttons
  - Right-click (laptop) or long-press (phone) a category to edit it
- **Deleting accounts works:** archive it, or delete it with its entries. Undo works for both.
- **Settings are grouped** into Devices & sync, Look & feel, Organise, and Your data.

## Updating later

If you get a newer version of these files, upload them to the same repo, replacing the old ones. Tally then shows "A new version is ready: Reload".

If you ever change `apps-script/Code.gs` in Google Apps Script, update the deployment so its URL stays the same:

1. Click **Deploy**, then **Manage deployments**.
2. Click ✏️ to edit the deployment.
3. Under **Version**, choose **New version**, then click **Deploy**.

## What's where

| File | Purpose |
|---|---|
| `js/core.js` | Data model, calculations, merge logic, notification parsing |
| `js/views.js` | Daily, Stats, Plan (goals, bills), Accounts, add/edit form, To review, search |
| `js/budgets.js` | Budgets, rollover and alerts |
| `js/settings.js` | Settings pages, sync wizard, notification guide, onboarding |
| `js/sync.js` | Google Drive sync and optional passphrase encryption |
| `js/io.js` | Money Manager import, CSV statements, Excel/CSV export, backups |
| `js/sqlite.js` | Built-in reader for Money Manager `.sqlite` files (no downloads needed) |
| `js/sqlitew.js` | Built-in SQLite writer, used for the Money Manager export |
| `js/mmexport.js` | Turns Tally data back into a Money Manager backup |
| `apps-script/Code.gs` | The script that runs in your Google account |

## Keyboard shortcuts (laptop)

- `N`: new transaction
- `/`: search
- `←` / `→`: previous or next month
