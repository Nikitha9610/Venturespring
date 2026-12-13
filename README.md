# VentureSprig — startup idea community

VentureSprig is a full-stack website where young founders can create accounts, share startup ideas, and attach PDF pitch decks for the community.

## Start locally

1. Install Node.js 22.13 or newer.
2. In the VS Code PowerShell terminal, run npm.cmd start (or npm start in Command Prompt).
3. Open http://localhost:3000.

The site uses Node's built-in SQLite support; no third-party packages are needed. The database is data/venturesprig.sqlite. Existing account and idea data from data/store.json is imported once on first startup. Pitch deck PDF files remain in data/decks/.

## Stored information

- Registered account details: name, email, phone, age, qualification, current situation, and password hash
- Submitted idea details and the stored pitch deck filename
- Anonymous page views aggregated by UTC date and page path

Anonymous visits are counted in aggregate. The site does not store visitors' IP addresses or identify anonymous visitors. The public stats show total page views and registered member count. Contact details shown on the site remain public.

Passwords are hashed with Node's built-in scrypt. Profile phone numbers are collected but are not SMS verified. The Gmail link opens a prefilled compose screen for feedback or questions; the visitor reviews and sends the message from Gmail.

## Before a public launch

This is a local-development starter, not a hardened production service. The SQLite database is intended for one server instance and needs backups and access-controlled deployment. For a public launch, add account recovery, email/phone verification, abuse reporting, rate limiting, HTTPS, and privacy/age protections for the regions where the community operates. Do not collect information you do not need.

## Render deployment

A Render Blueprint is included in render.yaml. It uses the free web-service plan and writes the SQLite database and pitch deck files under /tmp/venturesprig-data.

To deploy:

1. Create a GitHub repository and upload the project files. Do not upload the data folder; it is ignored by Git.
2. In Render, choose New → Blueprint, connect the GitHub repository, and deploy the venturesprig service.
3. After deployment succeeds, open the onrender.com URL shown on the Render service page.

Free services can spin down when idle, and local files are ephemeral. The database, accounts, and uploaded pitch decks can be lost after a restart or redeploy. This setup is for a demo; use a paid service with persistent storage or a managed database before collecting real user data. Render's current requirements and disk behavior are described in its Web Services and Persistent Disks documentation.


The Render Blueprint requests the custom domain cnrreddy.com. After deployment, update the domain DNS records using the exact values shown in the Render service settings, then verify the domain. Render can issue HTTPS after DNS verification.


## Educational reference pitch decks

The home page includes three fictional example pitch decks for education, sustainability, and social impact. Download them from the "Pitch decks to learn from" section. They match the site colors: violet, lilac, coral, and warm yellow. They are for learning only. Regenerate the PDFs with `npm run generate:decks`.
