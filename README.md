# RentEase

RentEase is a local landlord and shared-PG management web application. Manage properties, units, tenants, leases, monthly rent invoices, electricity readings, payments and expenses from one landlord-scoped workspace.

The application uses **Microsoft SQL Server, not PostgreSQL**. It is an incremental implementation intended for local use, not a production-ready implementation of every property-management feature.

## Contents

- [Technology and requirements](#technology-and-requirements)
- [Local setup on Windows](#local-setup-on-windows)
- [Render deployment](#render-deployment)
- [Updating an existing installation](#updating-an-existing-installation)
- [Application guide](#application-guide)
- [Billing rules](#billing-rules)
- [Google sign-up and sign-in](#google-sign-up-and-sign-in)
- [Password recovery](#password-recovery)
- [Commands and development](#commands-and-development)
- [Troubleshooting](#troubleshooting)
- [Data protection and production readiness](#data-protection-and-production-readiness)

## Technology and requirements

| Component | Implementation |
| --- | --- |
| Web framework | Next.js 16.5.1, App Router |
| UI | React 19, TypeScript, Tailwind CSS 4 and shared CSS |
| Authentication | NextAuth 4, email/password credentials, optional Google OAuth and JWT sessions |
| Database | Microsoft SQL Server through Prisma 6.19.3 |
| Financial arithmetic | Prisma Decimal; database amounts use `Decimal(19, 2)` |
| Invoice PDFs | pdfmake 0.3.16 with locally bundled fonts |
| Tests | Vitest |
| Runtime | Node.js **22.12 or later**; Node 24 is used on the current development machine |

For local setup, install:

- A supported Node.js runtime and npm.
- SQL Server or SQL Server Express.
- SQL Server Configuration Manager to configure TCP/IP.
- SQL Server Management Studio (SSMS), or `sqlcmd`, to create the database and inspect SQL Server.

Internet access is needed to install npm dependencies and to use optional Google sign-in. Email/password authentication and billing use the local application/database. No email-delivery service, cloud database, external image service or remote font downloads are required. PDFs are generated locally.

## Local setup on Windows

Run the commands below in **PowerShell**, from the application folder. Replace sample paths, server names and ports with your own values.

### 1. Select Node.js and open the project

```powershell
Set-Location 'C:\path\to\RTM_Personal'
node --version
npm.cmd --version
```

On the current development machine, Node 24 is installed at `C:\nvm4w\v24.19.0`. If the terminal is using an older runtime:

```powershell
$env:PATH = 'C:\nvm4w\v24.19.0;' + $env:PATH
node --version
npm.cmd --version
```

This changes the current terminal only. Repeat it in new terminals; do not change a shared machine's global runtime just for this application. Use `npm.cmd` rather than `npm` if PowerShell blocks `npm.ps1`.

### 2. Configure SQL Server

1. Start the SQL Server service for your chosen instance.
2. In SQL Server Configuration Manager, open **SQL Server Network Configuration > Protocols for your instance**.
3. Enable **TCP/IP**. Review the enabled IP addresses and the **IPAll** port settings.
4. Restart that SQL Server instance after changing its networking settings. Coordinate restarts if other applications use it.
5. Determine its actual listening TCP port from Configuration Manager or the SQL Server startup/error log in SSMS. Do not assume it is `1433`.

A named instance can work through shared memory in SSMS or `sqlcmd` while still being unavailable to Prisma over TCP. The application connection string specifies a host and TCP port.

**Previously validated development-machine configuration:**

- Instance: `.\SQLEXPRESS`
- Authentication: Windows integrated authentication
- TCP port: `58010`

Verify these values before using them on your machine. Dynamic ports can change after an instance restart. A fixed port is an optional administrator-managed choice, not an application requirement.

### 3. Create a dedicated database

Use a **new, dedicated** database for a fresh installation. Do not point schema-creation commands at a shared database.

In SSMS, connect to your instance and create a database named `RentEase`, or use this example **only if that database does not already exist**:

```powershell
sqlcmd -S '.\SQLEXPRESS' -E -C -b -Q "CREATE DATABASE [RentEase];"
```

The database-creation identity needs appropriate SQL Server permissions. The identity used for initial schema setup needs permission to create tables and indexes in this dedicated database; the running application needs access to read and write its tables.

- **Windows authentication:** run the application under a Windows account with access to the database. A successful connection from an administrator's terminal does not prove that another account can connect.
- **SQL Server authentication:** configure SQL Server authentication and a dedicated login with access to this database. Do not use an administrator login as the application's routine identity.

Verify TCP connectivity, replacing the sample port:

```powershell
$sqlPort = 58010 # Replace with your instance's actual TCP port.
sqlcmd -S "tcp:localhost,$sqlPort" -E -C -b -d RentEase -Q "SELECT DB_NAME() AS DatabaseName, @@SERVERNAME AS ServerName;"
Test-NetConnection -ComputerName localhost -Port $sqlPort
```

`-E` selects Windows authentication. `-C` trusts the server certificate for this local diagnostic. Use trusted certificates instead of bypassing certificate validation in production.

### 4. Configure environment variables

For a fresh installation, copy [`.env.example`](.env.example) to `.env`. **Do not overwrite an existing `.env` when upgrading.**

```powershell
Copy-Item -Path .env.example -Destination .env
```

Edit `.env` with your own values. For Windows authentication:

```dotenv
DATABASE_URL="sqlserver://localhost:YOUR_PORT;database=RentEase;integratedSecurity=true;encrypt=true;trustServerCertificate=true"
NEXTAUTH_URL="http://127.0.0.1:3000"
NEXTAUTH_SECRET="YOUR_LONG_RANDOM_SECRET"
```

Alternatively, for SQL Server authentication, replace the `DATABASE_URL` line:

```dotenv
DATABASE_URL="sqlserver://localhost:YOUR_PORT;database=RentEase;user=YOUR_USER;password=YOUR_PASSWORD;encrypt=true;trustServerCertificate=true"
```

Generate your own authentication secret:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Copy the output into `NEXTAUTH_SECRET`. Never commit it or share it with diagnostic logs.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQL Server host, actual TCP port, database and authentication settings |
| `NEXTAUTH_URL` | The application's actual browser origin, including its port |
| `NEXTAUTH_SECRET` | A private random secret used by authentication |
| `GOOGLE_CLIENT_ID` | Optional Google OAuth web-client ID; configure together with the secret |
| `GOOGLE_CLIENT_SECRET` | Optional private Google OAuth web-client secret; server-side only |

Use one browser origin consistently. `http://localhost:3000` and `http://127.0.0.1:3000` are different cookie origins. If you prefer `localhost`, change `NEXTAUTH_URL` and use that address consistently.

Connection-string passwords containing reserved characters must be escaped according to [Prisma's SQL Server connection-string documentation](https://www.prisma.io/docs/orm/v6/overview/databases/sql-server#connection-details). The certificate-trust setting above is for local development only.

### 5. Install dependencies and create the schema

For a **fresh, empty, dedicated database**:

```powershell
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:push
```

`npm.cmd ci` installs the versions recorded in the lockfile. `db:generate` generates Prisma Client. `db:push` changes the database schema using [the current Prisma schema](prisma/schema.prisma).

**Do not use `db:push`, reset commands or data-loss acceptance flags to upgrade an existing database without reviewing their effects.** Existing installations should follow the next section instead.

Fresh databases created from the current schema already contain the electricity, recovery, automation and Google-account fields. Do not run the legacy additive SQL scripts against them.

### 6. Run the application

Development mode:

```powershell
npm.cmd run dev -- --hostname 127.0.0.1
```

Open **http://127.0.0.1:3000**. Development mode rebuilds changes automatically.

For a local production build, stop the development server first:

```powershell
npm.cmd run build
npm.cmd start -- --hostname 127.0.0.1
```

Keep the start command running. Use **Ctrl+C** in its terminal to stop it. Bind to loopback for local-only use; do not expose this starter publicly.

Readiness check from another terminal:

```powershell
(Invoke-WebRequest -Uri 'http://127.0.0.1:3000/login' -UseBasicParsing).StatusCode
```

An HTTP response verifies the web server, not the database or billing workflows. Also sign in and load a database-backed screen.

### 7. Set up your first rental workflow

1. Register an email/password landlord account, or use **Continue with Google** after [configuring Google OAuth](#google-sign-up-and-sign-in). New Google accounts use INR; for password accounts, choose **INR** if you need electricity billing at the fixed rupee rate.
2. Add a property and its first unit.
3. Add a tenant with a monthly due day from `1` to `31`.
4. Create a lease for that tenant and unit, including dates and monthly rent.
5. Generate a rent invoice for a billing month that overlaps the lease, or use **Generate all due invoices** for the current month.
6. On **Electricity**, select the invoice and enter readings if applicable.
7. On **Payments**, select the tenant, billing month and payment details.
8. Expand the tenant's invoice row and use **Download PDF**.
9. In **Settings**, enroll recovery questions before you need password recovery.

There are no default credentials or seeded tenants. Create your own account and records.

## Render deployment

The npm launcher paths use forward slashes, which Node accepts on Windows and Linux. Do not replace them with unquoted Windows backslashes: Linux shells strip the backslash in `scripts\next-server.mjs`, producing `scriptsnext-server.mjs` and `MODULE_NOT_FOUND`.

For a Render Node web service using the project folder as its root directory:

| Setting | Value |
| --- | --- |
| Build command | `npm ci --include=dev && npm run db:generate && npm run build` |
| Start command | `npm start -- --hostname 0.0.0.0 --port "$PORT"` |
| Runtime | A supported Node.js version; Node 24 LTS is recommended |
| Health check path | `/login` (checks HTTP readiness, not database availability) |

Set private environment variables in Render rather than uploading `.env`:

- `DATABASE_URL`: a SQL Server/Azure SQL database reachable securely from the Render service. Your Windows PC's `localhost` or `.\SQLEXPRESS` is **not** accessible as Render's localhost. Use a trusted TLS certificate and an appropriate secure network connection; do not expose your local SQL Server publicly.
- `NEXTAUTH_SECRET`: a strong private authentication secret.
- `NEXTAUTH_URL`: the service's actual HTTPS origin, such as `https://your-service.onrender.com`.
- Optional `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: configure Google's authorized callback as `https://your-service.onrender.com/api/auth/callback/google`.

The database must already have the reviewed current schema. Prisma Client generation does not create or migrate tables. Do not run local-only recovery commands or blindly apply additive SQL scripts during deployment.

Deploy the updated project, including `package.json` and `scripts/next-server.mjs`, then redeploy/rebuild in Render. These settings fix launcher and network binding issues; they do not replace the [production-readiness work](#before-production) described below.

## Updating an existing installation

1. Back up the dedicated database and preserve your private environment configuration.
2. Stop the application's running server before replacing its production build or changing its schema.
3. Review the current [schema](prisma/schema.prisma) and the additive scripts below. Apply **only scripts for features missing from that database**.
4. Install the updated locked dependencies with `npm.cmd ci`.
5. Run `npm.cmd run db:generate`.
6. Run the appropriate tests, lint and production build.
7. Restart with `npm.cmd start -- --hostname 127.0.0.1` and verify sign-in, existing records and financial totals.

These scripts are manual, additive upgrades, **not an automatically tracked Prisma migration history**. They are not safe to rerun blindly: adding an existing column or table will fail. The current development database already had these upgrades applied during development.

| Upgrade script | Required only when these features are missing |
| --- | --- |
| [`add-tenant-active.sql`](prisma/add-tenant-active.sql) | Tenant `active` flag; existing tenants default to active |
| [`add-invoice-automation.sql`](prisma/add-invoice-automation.sql) | Lease `createdAt` and persisted `AutomationState`; legacy lease timestamps allow the initial historical backfill |
| [`add-tenant-due-day.sql`](prisma/add-tenant-due-day.sql) | Tenant `dueDay`, copied from existing leases |
| [`add-password-recovery.sql`](prisma/add-password-recovery.sql) | User recovery-answer hashes, `authVersion` and `RecoveryLimit` |
| [`add-electricity.sql`](prisma/add-electricity.sql) | Invoice `electricityUnits`, defaulting to zero without changing existing amounts |
| [`add-electricity-readings.sql`](prisma/add-electricity-readings.sql) | Nullable invoice previous/current readings; existing readings remain unrecorded |
| [`add-google-auth.sql`](prisma/add-google-auth.sql) | Nullable user password hash and a separate `GoogleAccount` identity table; existing password hashes and records are preserved |

For a legacy installation missing all of these features, review and apply the scripts in the table's order. For a partial upgrade, inspect existing columns and tables in SSMS first.

Example execution, **after backing up and confirming that the corresponding column is absent**:

```powershell
sqlcmd -S '.\SQLEXPRESS' -E -C -b -d RentEase -i '.\prisma\add-electricity.sql'
```

Use your actual instance and database. `-b` reports SQL errors as a failing exit status; stop and investigate a failed script rather than continuing blindly.

The tenant due-day upgrade refuses to proceed if one tenant has leases with conflicting due days. Resolve those conflicts deliberately before retrying. Tenants without an existing lease can remain without a due day after this upgrade; set one on **Tenants** before creating a lease.

Do not remove invoices or payments to resolve migration errors. There is no automatic rollback or migration-deployment command supplied for these manual upgrades.

## Application guide

### Screens

| Screen / route | Available features |
| --- | --- |
| Dashboard `/dashboard` | Financial cards, portfolio/occupancy overview, cash-flow summary, financial filters and expandable tenant invoices |
| Properties `/properties` | Add/edit properties, create units and filter the property table |
| Tenants `/tenants` | Add/edit tenants, set due days, view outstanding balances, activate/deactivate and delete eligible tenants |
| Tenant details `/tenants/[tenantId]` | Contact details, last electricity reading, monthly dues, leases, invoice details, payments and PDF links |
| Leases `/leases` | Add/edit rental terms, select tenant/unit and filter lease history |
| Rent invoices `/invoices` | Individual or current-month bulk generation, one expandable row per tenant and PDF downloads |
| Payments `/payments` | Select tenant and payment month, view all monthly dues, record partial/full payments and filter payment history |
| Electricity `/electricity` | Previous/current readings, live charge preview, generate/update bills and expandable tenant billing history |
| Expenses `/expenses` | Record property expenses and filter spending |
| Reports `/reports` | Filtered invoice, receipt and expense summaries with basic cash flow and invoice PDF links |
| Settings `/settings` | Edit your name and email; connect Google after confirming the current password; enroll/replace recovery questions for password accounts; Google-only accounts see Google-managed recovery guidance |
| Authentication | Register `/register`, sign in `/login`, optional Google sign-up/sign-in on both pages, recover local passwords `/forgot-password` |

Each account accesses its own landlord-scoped records. Tenant names link to details scoped to the signed-in landlord.

### Design and navigation

- Teal/navy styling, gradient page headers, color-accented summary cards, refined tables, form controls and status badges.
- Financial cards appear before the financial-filter panel on Dashboard and Reports.
- **Menu** opens a dark slide-out sidebar on desktop and mobile. Navigation is hidden by default.
- The current section is highlighted, including **Tenants** when viewing a tenant's details.
- Select a link, click outside, press Escape or use the close button to dismiss the flyout.
- The modal contains keyboard focus, restores focus on close and prevents background scrolling.
- Short entrance animations, a brief workspace-indicator pulse and hover effects respect the device's reduced-motion preference.
- Responsive cards and forms adapt to smaller screens. Wide tables scroll inside their own containers.

The workspace indicator is a visual treatment, not a database-health monitor. Animations do not introduce live data streaming or background dashboard refreshes.

### Filters, dates and expanded tables

- Tables support relevant search, property/unit, status, category, month, method or date filters, with clear/reset controls.
- Table filters operate independently. Lease date filters select overlapping rental terms.
- Use **Export Excel** on a table to download its matching rows as an `.xlsx` file. Exports follow active filters, omit action buttons and preserve displayed values as text. Grouped invoice exports contain tenant summaries and all matching invoice details on separate sheets, including collapsed details. The export button is disabled when no rows match.
- Dashboard and Reports financial filters also affect matching financial summaries.
- Invoice filters use billing month and due date; receipts and expenses use transaction dates.
- Cash flow uses the selected month, or the current month by default.
- Invoice status filters invoices and associated receipts, but does not filter expenses.
- Portfolio counts follow property/search filters. Occupancy is evaluated at the selected month's first day, or today if no month is selected.
- Displayed dates use **`01 Dec 2026`**; billing months use **`Dec 2026`**. Native date/month inputs and internal values remain ISO and may appear in the browser's own locale.

Dashboard, Rent invoices and Electricity group matching invoices into **one row per tenant ID**, not by tenant name. Expand to view that tenant's individual months. Filtering happens before grouping, so summary totals equal the matching expanded details.

Dashboard and Rent invoices use compact expanded columns:

`MONTH | DUE DATE | RENT | UNITS USED | ELECTRICITY | TOTAL AMOUNT | PAID | BALANCE | STATUS | ACTIONS`

Property/unit remains in the tenant summary and applicable filters. Electricity, tenant details and PDFs retain the full meter-reading information.

## Billing rules

### Tenants and leases

- Multiple tenants can share a unit; there is no configured tenant-capacity limit for a shared PG unit.
- The same tenant cannot have overlapping leases for the same unit. Inclusive date overlap is rejected.
- New leases require an active tenant with a configured due day.
- Deactivation preserves existing leases, invoices and payments; it prevents creating a new lease for that tenant.
- Tenants with lease history cannot be deleted. Deactivate them instead.
- Changing a tenant's due day updates the due day on their leases for future invoice generation. Issued invoices are not changed.
- Editing lease rent or dates does not recalculate issued invoices.
- Once a lease has invoices, its tenant and unit cannot be changed; its dates must still overlap every invoiced month.

### Rent invoices and automatic generation

- One invoice is allowed per **lease and billing month**; SQL Server enforces the unique `(leaseId, period)` key.
- Manual generation requires the billing month to overlap the lease.
- Rent is the **full monthly lease amount**, including partial first/last months. Proration is not implemented.
- Invoice status is derived from amount paid, remaining balance and due date: paid, partially paid, unpaid or overdue.
- Due days `29` to `31` fall on the last day of shorter months.
- **Generate all due invoices** creates this landlord's current-month invoices due today or earlier, subject to the lease term. Existing invoices are skipped.

Automatic generation uses the **Asia/Kolkata calendar date**:

1. The supplied `dev` and `start` scripts enable the scheduler.
2. It checks at startup and once every minute while the Node.js server is running.
3. On first enablement, it backfills due dates through that enablement date for leases already in the database. Completion is persisted in `AutomationState`, once per database.
4. Subsequently it generates only invoices whose due date is the current day and falls within the lease term.
5. Inactive tenants' existing leases continue to be billed.

Important operational limits:

- Keep both the application server and SQL Server running for scheduled generation.
- The scheduler does not run during `npm.cmd run build`.
- Starting Next.js directly bypasses the wrapper that enables automation; use the supplied npm scripts.
- Missed dates after the initial backfill are **not automatically caught up on later days**. Use current-month bulk generation or manual generation.
- Leases added after the initial enablement are not included in that initial historical backfill. Manually generate any required older months.
- Errors are logged in the server terminal and retried while the server remains running.
- This in-process scheduler is not an external always-on service. Do not reset `AutomationState` to try to force catch-up.

### Electricity

Electricity is billed **per tenant on one selected, existing monthly invoice**, at a fixed **INR 8 per unit**. It is available only for INR accounts.

```text
Units used = Current reading - Previous reading
Electricity charge = Units used x 8
Invoice amount = Original billed rent + Electricity charge
```

Example: previous `1000`, current `1125` gives `125` units and an electricity charge of INR `1000`.

Reading behavior:

- The first previous reading is entered manually.
- Later invoices carry forward the latest recorded current reading from an earlier billing month for that tenant, and lock that baseline.
- Generating a bill saves and locks its original previous reading.
- The current reading remains editable. **Update electricity bill** corrects the same invoice from its original baseline; it does not add an incremental charge from the previously saved current reading.
- Saving the same readings repeatedly does not duplicate the charge.
- Corrections replace the old electricity charge while preserving the original billed rent, even if the lease rent was subsequently edited.
- Existing bills in other months retain their own saved readings and amounts.
- The last tenant reading is selected by billing month, due date and creation date, not the largest numeric reading. A newer invoice without readings does not hide the last recorded reading.

Validation:

- Readings must be whole numbers from `0` to `2147483647`.
- Current cannot be below previous.
- Locked/carried-forward previous readings are verified on the server.
- A correction cannot reduce the total invoice amount below payments already received.

The electricity charge is included in invoice totals, tenant dues, dashboard/report balances and payable amounts. Adding or increasing electricity can make a previously paid invoice outstanding again. Legacy invoices with units but no readings display **Not recorded** until readings are entered.

### Payments

1. Select a tenant to view total outstanding and all unpaid monthly dues, including electricity and future-dated issued invoices.
2. Select **Payment for month**, independently of the actual payment date.
3. Enter the amount, payment date and method.
4. Submit **Record payment**.

The application allocates only within the selected billing month:

- Oldest unpaid invoice first, ordered by due date, creation date and ID.
- Partial payments are supported.
- An amount exceeding that month's outstanding total is rejected; it is not carried into another month.
- All allocations are saved together in a serializable transaction.
- One submission can create multiple invoice-level payment-history entries. There is no separate payment-group/receipt model.
- Fully paid months are removed from available unpaid-month choices.
- Changing tenant or month clears the entered amount; changing tenant also clears the month.
- Monthly-dues table filters do not change the tenant's total outstanding or the payment month.
- The submit button prevents repeat submission while the request is pending.

All financial amounts in an account use the currency selected at registration. Currency conversion, advance-payment credit and cross-month automatic allocation are not implemented.

### Invoice PDFs

Use **Download PDF** in expanded invoice rows, tenant details or Reports.

PDFs include the landlord and tenant, property/unit, billing month, due date/status, rent/electricity breakdown, readings, payment history and outstanding balance. Long payment histories can span multiple pages.

- Automatically generated, manually generated and bulk-generated invoices all support downloads.
- Downloading is on demand, not automatically triggered when invoices are generated.
- The PDF reflects the latest saved readings and payments.
- Files are generated locally, are not persisted in the database or a PDF folder, and are served with private/no-store caching.
- The authenticated route is `/api/invoices/[invoiceId]/pdf`; another landlord's invoice is not accessible.
- PDFs are invoices, not a separate payment-receipt feature. Email delivery and bulk PDF export are not implemented.

## Profile settings

Open **Settings > Profile** to update your full name and email address, then select **Save profile**. Names must be 1-100 characters after trimming; emails must be valid, at most 254 characters, and unique. Email addresses are trimmed and stored in lowercase.

- Updating your name does not require a password.
- For password accounts, changing email requires your current password. Confirmation is limited to five attempts per account per 15 minutes. Use the new email for later password sign-in and recovery.
- Google-only accounts can update their name, but their email is read-only in RentEase. The server also rejects direct attempts to change that email.
- An already-connected Google identity remains attached to the same account when a password account changes email. Changing profile email does not connect or replace a Google identity.
- Profile updates preserve your account ID, password, recovery answers, currency and all rental records. Existing valid sessions remain signed in and refresh their profile details from the database.

### Logout and permanent account deletion

In **Settings > Account session**, select **Log out** to end this browser's session without deleting any data.

In **Settings > Delete account**, select **Delete account** to open the confirmation form. Type the account's email, check the permanent-deletion confirmation, and enter the current password for password accounts. Google-only accounts must use **Verify with Google** and confirm deletion within five minutes of that Google sign-in. Older sessions require re-verification; refreshing a session does not reset this five-minute window.

**Permanently delete account** removes only that landlord's account, Google connection, properties/units, tenants, leases, invoices/payments and expenses in one serializable transaction. Known recovery-attempt records are also removed. Any database failure rolls the deletion back; inconsistent cross-landlord references block deletion rather than removing another landlord's data. Deletion attempts are limited to five per account per 15 minutes.

After deletion, the browser is signed out and other sessions lose access because the landlord no longer exists. **Cancel** does not change data. This cannot be undone; export needed data first. Independent SQL Server backups are not deleted. Removing the RentEase Google connection does not delete the Google account.

## Google sign-up and sign-in

**Continue with Google** is available on Register and Sign in. It is disabled with a setup message until both Google environment variables are configured. No Google OAuth credentials are included in the repository.

### Configure Google OAuth

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or choose your own project.
2. Configure the Google OAuth consent screen / Google Auth Platform branding and audience. If the app is in testing mode, add the Google accounts that will test it.
3. Create an **OAuth client ID** with application type **Web application**.
4. Add the exact authorized redirect URI for the origin used by this application:
   - `http://127.0.0.1:3000/api/auth/callback/google`
   - Or `http://localhost:3000/api/auth/callback/google` if your `NEXTAUTH_URL` and browser use `localhost`.
5. Add your credentials to your private `.env`, not to source code or chat:

```dotenv
GOOGLE_CLIENT_ID="YOUR_GOOGLE_WEB_CLIENT_ID"
GOOGLE_CLIENT_SECRET="YOUR_GOOGLE_WEB_CLIENT_SECRET"
```

6. Verify `NEXTAUTH_URL` matches the browser origin, apply the Google schema upgrade for an older database, and restart the server. For a production build, rebuild and restart so the authentication screens also reflect the configuration.
7. Select **Continue with Google**, choose a Google account, complete Google's consent, and return to Dashboard.

If you change the host or port, update both `NEXTAUTH_URL` and Google's authorized redirect URI. Non-local deployments need an appropriate HTTPS origin and Google consent/production configuration. The callback path remains `/api/auth/callback/google`.

Only basic `openid email profile` permissions are requested. The application does not request Google Drive, Gmail or Calendar access. Google-only sign-in and recovery require internet access.

### Account and recovery behavior

- Google must return a valid profile with a verified email and matching provider identity.
- First sign-in with an unused email creates a landlord account with **INR** currency, no local password, and a persisted Google identity.
- Subsequent sign-ins resolve the same landlord using Google's stable account ID, not an email-only match. Existing rental data remains attached to that landlord.
- If a first-time Google identity matches an existing password account's email, Google sign-in can recover that same account without the forgotten password. Recovery requires a verified email for which Google is authoritative: Gmail (`@gmail.com`) or Google Workspace (a hosted-domain `hd` claim).
- First-time Google recovery atomically connects the Google identity, disables the old password, clears both local recovery answers and increments the session version to sign out old sessions. The new Google session uses the existing landlord ID. Name, email, currency and rental data are preserved.
- For third-party Google-account email addresses without a hosted-domain claim, Google's `email_verified` flag alone does not prove current mailbox ownership. Recover the password using enrolled questions, then use password-confirmed Settings linking instead. See [Google's email-ownership guidance](https://developers.google.com/identity/sign-in/web/backend-auth).
- Password accounts can connect Google without changing their account ID, currency, password, recovery settings or rental data. Once connected, either sign-in method opens the same workspace.
- Google-only users cannot sign in using a local password or enroll/reset a local password through security questions. Settings explains that Google manages their password and recovery.
- Existing password registration, sign-in, recovery and session invalidation remain supported.
- Google authentication uses the application's existing JWT session and database landlord ID. Provider access/refresh tokens and Google profile pictures are not stored in the application session or identity table.

For password-account recovery, use the next section. For a Google account, recover access through Google and then select **Continue with Google** again.

### Connect Google to an existing password account

1. Sign in to RentEase using the existing email and password.
2. Open **Settings > Google sign-in**.
3. Enter your **current password to connect Google**, then select **Connect Google**.
4. Choose the Google account whose verified email matches the email displayed in Settings.
5. Complete Google sign-in and return to Settings. A successful connection is confirmed from the saved database identity.
6. On later visits, **Continue with Google** signs into this same account.

The password-confirmation step is limited to five attempts per account per 15 minutes. It creates a short-lived, encrypted HTTP-only authorization cookie. Linking requires the explicit Settings flow, the same signed-in account and password version, and a matching verified Google email. Authorization expires after five minutes and is consumed on the Google callback; confirm your password again after cancellation, expiry or a failed attempt.

Linking and recovery run in serializable database transactions. They never move another landlord's Google identity or replace an account's different existing Google connection. Matching email alone is not sufficient: first-time password-free recovery requires authoritative Google verification, while Settings linking requires current-password confirmation. Already-connected accounts keep their existing password and recovery methods. Disconnecting or replacing a Google connection is not implemented.

### Forgot the local password: recover using Google

Select **Continue with Google** on the sign-in page and choose the Google account with exactly the same email as your RentEase password account. For verified Gmail and Google Workspace addresses, this signs you into your existing workspace without asking for the old password.

This one-time recovery switches the account to Google-only sign-in: the old password and security answers stop working, and old sessions are signed out. Future Google sign-ins reuse the saved Google identity without repeating recovery. An account connected through Settings instead retains password sign-in. Recovery does not create a duplicate landlord or change existing rent, invoices, payments or currency.

### Verification

Unit tests cover verified-profile validation, identity reuse, authoritative-email recovery and credential/session revocation, third-party email protection, concurrent creation/recovery, canonical session IDs, provider configuration, Google-only recovery restrictions, password-confirmed linking, authorization expiry/consumption and session/account isolation.

An opt-in SQL Server smoke test creates uniquely named fixture accounts and removes only those fixtures. Run it against a dedicated test database with the current schema and a private environment file:

```powershell
$env:RENTEASE_GOOGLE_INTEGRATION = '1'
node --env-file='C:\private\rentease-test.env' .\node_modules\vitest\vitest.mjs run src\lib\google-auth.integration.test.ts
Remove-Item Env:\RENTEASE_GOOGLE_INTEGRATION
```

Replace the private file path; it must supply the test database's `DATABASE_URL`. These tests do not contact Google or substitute for completing a real Google OAuth sign-up with your own configured credentials. Without the opt-in flag, the live SQL tests are skipped by the normal test command.

## Password recovery

This is a **local security-question recovery workflow for email/password accounts**, not email recovery. Google-only accounts use Google-managed recovery instead.

### Enroll

Sign in, open **Settings**, enter your current password and answer both fixed questions shown on the page. Answers must be 8-200 characters. They are normalized for case/extra whitespace and stored as salted hashes.

After enrollment, Settings displays each question with a read-only masked answer and an **Answer saved** label. Masks are display-only: neither the original answers nor their hashes are sent to the browser. Use **Replace answers** to enter both new answers and confirm your current password; **Cancel** leaves saved answers unchanged. Original answer text cannot be retrieved from the one-way hashes.

Use private, hard-to-guess phrases, not public personal facts. Accounts without enrolled answers cannot use public security-question recovery. A trusted local administrator can use the command below to restore password access.

### Reset

On **Forgot password**, enter your email, both enrolled answers and a new password. The password must have at least 8 characters and at most 72 UTF-8 bytes.

- Unknown accounts and incorrect answers receive the same failure message.
- Recovery and enrollment allow five attempts per account per 15-minute window, tracked in SQL Server.
- A successful reset invalidates existing sessions and removes the old recovery answers.
- Sign in with the new password and enroll fresh answers afterward.

Security questions are weaker than verified email recovery or MFA. Do not expose this workflow publicly without stronger recovery and abuse protections.

### Local administrator recovery

If a password account has neither enrolled recovery answers nor an already-connected Google identity, a trusted administrator with access to this application's local SQL Server can reset its password from the project folder:

```powershell
npm.cmd run account:recover -- --email 'owner@example.com'
```

Use a supported Node.js runtime and the private `.env` containing the intended database connection. The command prompts for a new password and confirmation **without displaying either value**. Do not pass passwords as command-line arguments or paste them into chat. Passwords must be at least 8 characters and at most 72 UTF-8 bytes. Non-interactive input is refused; Ctrl+C at a password prompt cancels before any database change.

Only the specified existing password account is updated. The reset clears old recovery answers and invalidates old sessions while preserving the landlord ID, profile, currency, Google connection and rental data. Google-only accounts and missing accounts are rejected; no account is created. Concurrent password/email changes cause a failure instead of overwriting newer account state.

Afterward, sign in with the new password. Open **Settings** to enroll recovery answers and, for a matching verified Google email, use **Connect Google**. This password-confirmed connection also supports non-Gmail Google accounts; later Google sign-in uses the saved identity.

This is an **offline administrator tool**, not a public recovery endpoint. Anyone with its database credentials can administer accounts; keep the project, environment file and SQL Server access restricted.

## Commands and development

Run commands from the project folder with a supported Node.js runtime.

| Command | Purpose |
| --- | --- |
| `npm.cmd ci` | Install locked dependencies; does not replace database setup |
| `npm.cmd run dev -- --hostname 127.0.0.1` | Run the local development server and enable invoice automation |
| `npm.cmd run build` | Create a production build and check TypeScript |
| `npm.cmd start -- --hostname 127.0.0.1` | Serve an existing production build and enable invoice automation |
| `npm.cmd test` | Run Vitest tests |
| `npm.cmd run lint` | Run ESLint |
| `npm.cmd run account:recover -- --email 'owner@example.com'` | Privately reset an existing password account using trusted local database access |
| `npm.cmd run db:generate` | Generate Prisma Client from the schema |
| `npm.cmd run db:push` | Change database schema; fresh dedicated databases only unless reviewed |
| `npm.cmd audit` | Inspect current dependency advisories |
| `npm.cmd audit --omit=dev` | Inspect runtime dependency advisories |

Example targeted component tests:

```powershell
npm.cmd test -- src\components\workspace-navigation.test.tsx src\components\flyout-menu.test.tsx
```

Before a code release:

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

Use a separate local test account/database for manual billing verification. Do not modify real tenants' bills or payments for testing. Do not build over a currently running production server's `.next` directory; stop it first, build, then restart.

### Project map

| Location | Responsibility |
| --- | --- |
| [`prisma/schema.prisma`](prisma/schema.prisma) | SQL Server models, relations and indexes |
| [`prisma`](prisma) | Manual additive upgrade scripts |
| [`scripts/next-server.mjs`](scripts/next-server.mjs) | Runtime-version check and automation-enabled Next.js startup |
| [`src/instrumentation.ts`](src/instrumentation.ts) | Scheduler startup hook |
| [`src/app`](src/app) | Application routes, server actions, authentication and PDF endpoint |
| [Workspace layout](<src/app/(app)/layout.tsx>) | Landlord-scoped shell, branding and flyout |
| [Section screens](<src/app/(app)/[section]/page.tsx>) | Main management screens and financial summaries |
| [Workspace actions](<src/app/(app)/actions.ts>) | Property, tenant, lease, invoice, electricity, payment and expense mutations |
| [`src/components`](src/components) | Navigation, filters, tables, expansion and billing/payment forms |
| [`src/lib`](src/lib) | Database/auth helpers, dates, money, recovery, automation, electricity and PDFs |
| [`src/app/globals.css`](src/app/globals.css) | Shared responsive theme and reduced-motion styles |
| [`vitest.config.mts`](vitest.config.mts) | Test runner configuration |

## Troubleshooting

### Old Node.js / `availableParallelism is not a function`

Check `node --version` in the same terminal used to start or build. Select Node 22.12+ using the terminal-local PATH example above. The startup wrapper reports unsupported versions explicitly.

### PowerShell blocks `npm.ps1`

Use `npm.cmd`. Changing the machine-wide execution policy is not necessary.

### SQL Server cannot be reached / Prisma `P1001`

- Verify the SQL Server service is running.
- Confirm TCP/IP is enabled and the instance was restarted after configuration changes.
- Recheck the listening port, especially after a dynamic-port restart.
- Test the explicit TCP connection, not just a named-instance shared-memory connection.
- Check firewall rules where relevant and confirm the application's Windows account or SQL login has database access.
- Review `.env` for the correct host, port and dedicated database.

Do not post an unredacted `DATABASE_URL` when requesting help.

### Login failure or SQL certificate errors

For SQL authentication, verify the login, authentication mode and database mapping. For integrated authentication, verify the account running Node.js. For a local self-signed certificate, the documented local trust setting may be needed; use a trusted certificate for deployment.

### Missing table/column or stale Prisma Client

For a fresh database, complete schema creation. For an existing database, inspect which additive upgrades are missing and follow the upgrade section. Regenerate Prisma Client and restart afterward. Do not blindly rerun scripts or accept data loss.

### Port `3000` is already in use

Stop your previous app instance from its own terminal. Inspect the listener if necessary:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object LocalAddress, OwningProcess
```

Do not terminate another application's process. To use another port, update `NEXTAUTH_URL` to that origin and start, for example:

```powershell
npm.cmd start -- --hostname 127.0.0.1 --port 3001
```

Then use `http://127.0.0.1:3001` consistently.

### Production build missing / CSS updates not visible

`start` requires a successful `build`. Stop the server, rebuild and restart after production code/CSS changes. Refresh the browser; use **Ctrl+Shift+R** if old assets remain cached.

### Sign-in redirects or sessions behave unexpectedly

Check `NEXTAUTH_URL`, the browser host/port and the secret, then restart after environment changes. Do not alternate between `localhost` and `127.0.0.1`. Password recovery intentionally invalidates old sessions and requires sign-in again.

### Google button disabled / Google redirect or access errors

- Set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the private environment and rebuild/restart as appropriate.
- Use a Google OAuth **Web application** client, not a mobile/desktop client.
- For `redirect_uri_mismatch`, match the complete callback URL, including scheme, host, port and `/api/auth/callback/google`.
- In Google testing mode, ensure the signing-in account is an allowed test user.
- A verified Google email is required.
- If you forgot the password, choose the same verified Gmail or Google Workspace email in **Continue with Google** to recover the existing account. First-time recovery revokes the old password, recovery answers and sessions. For a third-party Google email without a hosted-domain claim, use enrolled password recovery and then **Settings > Google sign-in > Connect Google**.
- For expired linking authorization or a changed session, sign in again and repeat password confirmation in Settings. Choose a Google account with the same verified email; other connections are never overwritten.
- Review the application's server terminal for persistence/configuration errors without sharing OAuth secrets.

### Automatic invoices do not appear

Check the server terminal for scheduler errors and confirm SQL Server is reachable. Use the supplied npm start/dev scripts, verify the tenant due day and lease dates, and compare against today's Asia/Kolkata date. A build alone does not run automation. For missed dates, use the documented bulk/manual generation paths.

### Electricity previous reading is disabled

This is intentional once a baseline is carried forward or saved. Edit the **current** reading to correct the selected bill. If the server reports a stale previous reading, reload the invoice; do not bypass the locked field.

### Payment month missing or amount rejected

Select a tenant with issued unpaid invoices. Fully paid months are unavailable. The maximum is the selected month's balance, not the tenant's all-month total.

### PDF download fails

Confirm sign-in and ownership, retry the individual invoice link, and inspect the server terminal for an explicit PDF error. Other landlords' invoice IDs return not found. No remote font service or local PDF-output directory needs to be configured.

### Animations are not visible

The app disables animations and hover movement when the operating system/browser requests reduced motion. That is intentional. Summary styling remains available.

### Home-directory lockfile warning during build

Next.js can warn that it ignored a `package-lock.json` in a parent/home directory. Run from the application folder. Do not remove another project's lockfile to silence the warning; an explicit project root in Next.js configuration is an optional reviewed configuration change.

## Data protection and production readiness

### Backups and local operations

- Back up the dedicated SQL Server database before upgrades and regularly during use. SSMS database **Tasks > Back Up** supports a full backup.
- Verify backups by restoring to a separate test database, not over the active database.
- Store private `.env` configuration securely and separately from source control.
- The repository ignores `.env`, `.env.local`, `node_modules` and `.next`. Check new files before committing; an ignore rule does not protect secrets pasted into another file.
- Database records persist across normal application restarts. Do not delete/reset the database as a routine startup step.
- Keep SQL Server and the Node.js process available for automation. The supplied server commands do not install a Windows service.
- Keep diagnostics local and redact credentials, secrets, tenant personal information and financial records before sharing.

### Current limitations

Implemented editing, table search/filtering, tenant deactivation, invoice PDFs and electricity billing are described above. The following are **not** supplied:

- Admin/tenant roles, tenant portal, verification of locally registered email addresses, MFA or login rate limiting.
- Verified email password recovery, reminders, scheduled notifications or email delivery.
- Maintenance workflows, agreements, document uploads or external storage integrations.
- Separate payment receipts, Excel import, downloadable PDF reports or bulk PDF export.
- Charts, a cross-application global search, dark mode or seed data.
- Prorated rent, configurable electricity tariffs, advance-payment credit or currency conversion.
- A general property/lease archive/delete workflow or an audit trail.
- Reviewed production migration history, an external scheduler or a managed deployment/service installer.

Reports are basic database-backed summaries, not downloadable financial statements. The visual refresh does not add real-time push updates or a health-monitoring system.

### Before production

Do not expose this local starter publicly until deployment security and abuse protection are completed. Plan for stronger authentication/recovery, authorization testing, reviewed migrations, backup/restore procedures, a reliable always-on scheduler, SQL Server concurrency/integration tests, observability, an accessibility review and secure HTTPS/certificate configuration.

Dependency advisories change over time. Run `npm.cmd audit` and `npm.cmd audit --omit=dev` against the current lockfile before deployment; do not treat a past clean runtime audit as a permanent guarantee. Review compatible updates deliberately rather than applying forced dependency upgrades blindly.

### Database Table Migration
node --env-file=.env.local node_modules/prisma/build/index.js db push