# Property landing page + back office

A fast, mobile-first property page for the MTN BrandX campaign, plus a back office for managing everything on it.

- **Public site:** `http://your-domain/` shows the homepage property; `http://your-domain/p/<web-address>` shows any published property.
- **Back office:** `http://your-domain/admin`

## Run it on your computer

Requires **Node.js 22.13 or newer** (it uses Node's built-in SQLite database).

```bash
npm install
npm start
```

Then open http://localhost:4000/admin. The first time it opens, it asks you to create the admin account.

## What the back office manages

| Area | What you can do |
|---|---|
| **Dashboard** | Visitors, total leads, bookings, WhatsApp taps, calls, conversion rate, daily charts, the visitor journey, upcoming viewings, and results by campaign. Filter by date range and property. |
| **Bookings** | Search and filter all viewing requests; change status (New → Confirmed → Completed / No-show / Cancelled); assign them to a team member; add notes; reschedule; call or send a WhatsApp confirmation in one tap; add phone or walk-in bookings by hand; export to CSV/Excel. |
| **Viewing schedule** | Day-by-day agenda for the next 7, 14 or 30 days, which you can print. |
| **Properties** | Create, duplicate, publish/unpublish and delete properties; choose the homepage property; edit the title, web address, status (Sold turns off booking), photos (drag-and-drop upload, automatic compression, captions, reordering, cover photo), floor plans, description, key specs, features, details, price, payment plans (amounts calculated automatically), location, nearby places, SEO title and description, a WhatsApp message per property, and a link-preview mock-up. |
| **Campaign links** | Create a tracked link for each SMS, ad or post (optionally opening the booking form straight away), copy it, and see visitors, bookings, WhatsApp taps, calls and conversion for each one. |
| **Settings** | Company name, RC number, address, privacy notice, disclaimer · phone and WhatsApp numbers and the opening message · viewing days, times, bookings per slot, how far ahead people can book, closed dates, viewing types and form wording · email alerts for new bookings (SMTP) · draft strip, announcement bar, Google Analytics, maintenance mode. |
| **Users** | Add team members as **Admin** (everything), **Editor** (properties, campaigns, bookings) or **Sales** (dashboard and bookings only); disable accounts; reset passwords. |
| **Activity log** | Every change, showing who made it and when. |

## Before the campaign goes live
1. Add the real property: details, photos and payment plans (**Properties**).
2. Fill in the real company and contact details (**Settings → Company**, **Contact & WhatsApp**).
3. Set viewing days, times and closed dates (**Settings → Viewings**).
4. Turn off the draft strip (**Settings → Website**).
5. Set up email alerts and send a test (**Settings → Email alerts**).
6. Create the MTN BrandX link (**Campaign links**) and use it in the message.
7. Book a test viewing on your phone, then check it shows up in **Bookings**.

## Hosting (Render)
The site is set up for [Render](https://render.com) using `render.yaml`:
1. In Render: **New → Blueprint**, connect GitHub, and pick this repository.
2. Render reads `render.yaml` and creates the web service (Starter plan, Frankfurt) with a 1 GB permanent disk at `/var/data`. Click **Apply**.
3. When the deploy finishes, open `https://<your-service>.onrender.com/admin` **straight away** and create the admin account. The first person to open it gets that account.
4. Optional: **Settings → Custom Domains** to use your own domain, e.g. `homes.yourcompany.com`.

Every push to `main` redeploys automatically. The database and photos are on the disk, so they survive redeploys.
The disk means each deploy has a short pause (under a minute) while the old version stops and the new one starts, so avoid deploying during a campaign send.

Other hosts work too, as long as they run Node.js 22.13+ and keep files between restarts (a VPS, Railway or Fly.io). Static-only hosts such as Vercel, Netlify or GitHub Pages won't work.

Environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | Port to listen on |
| `DATA_DIR` | `./data` | Where the database file `site.db` lives |
| `UPLOAD_DIR` | `./public/uploads` | Where uploaded photos are stored |

Always serve the site over **HTTPS** in production. Sign-in cookies are marked secure automatically when they are.

## Backups
Everything lives in two places: the database **`site.db`** (content, bookings, users, statistics) and the **uploads** folder (photos). Locally these are `data/` and `public/uploads/`; on Render they are `/var/data/db` and `/var/data/uploads`.
Render takes a daily snapshot of the disk automatically (see the service's **Disks** tab). Also export bookings to CSV from the back office now and then.

## Files
- `server.js`: web server, public pages and all the APIs
- `lib/db.js`: database tables, default settings and sample content
- `lib/auth.js`: sign-in, sessions and roles
- `public/index.html`: the public page template (filled in from the database)
- `admin/`: the back office (`index.html`, `admin.css`, `admin.js`)
- `render.yaml`: Render hosting settings
