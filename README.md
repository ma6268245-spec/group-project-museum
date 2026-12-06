# Group Project Museum

**A private workspace for student teams that turns approved project work into shareable portfolio exhibits.**

Plan assignments, review contributions, and show recruiters, instructors, or hackathon judges what your team built and who contributed.

[Visit the live site](https://group-project-museum.vercel.app/) · [Try the Museum replay](https://group-project-museum.vercel.app/#museum) · [Open the workspace](https://group-project-museum.vercel.app/workspace)

## What you can do

| Use case | How it works |
| --- | --- |
| Set up a course project or capstone | Create an account with email and password or Google. Copy your permanent Account ID so teammates can send friend requests and project invitations. Create a project with a deadline, invite teammates, and assign tasks with acceptance criteria and prerequisites. |
| Submit and review work | Teammates start tasks, report blockers, and submit evidence links with notes. Project owners approve submissions or request revisions. Teammates can resubmit, and the review history stays with the task. |
| Keep a team on schedule | Use My Tasks to track assignments across projects, the Timeline to follow project activity, and the Calendar to manage deadlines and checkpoints. Export dates as an `.ics` file. The overview shows workload, next steps, and an interactive comparison of planned and completed work. |
| Share a portfolio exhibit | Choose approved work, write a public summary, add contributor credits and evidence links, and preview the exhibit before publishing. Visitors can use the link without signing in. Unpublishing revokes that link. |

## Public landing page and private workspace

The landing page includes **The missed handoff**, an interactive Museum replay. Play through a team handoff, move the integration checkpoint, or reset the timeline to see how the timing affects the project. The replay is available without an account.

The signed-in workspace has eight views: **Overview**, **My Tasks**, **Timeline**, **Project exhibit**, **Calendar**, **Projects**, **Friends**, and **Invitations**. These views use your saved projects and tasks. In-app notifications surface invitations, review activity, and due work. Password recovery is available from the account page. Scheduled email reminders are deferred.

Published exhibits use a snapshot of the fields the owner chooses to share. Workspace membership, task history, and private notes stay within the project. Supabase row-level security controls workspace access.

## Design preview

![Museum replay preview showing the checkpoint timeline and its controls](docs/screenshots/museum.jpg)

*Development screenshot of the Museum replay.*

The interface uses a warm palette of rust (`#78290F`), orange (`#FF7D00`), and cream (`#FFECD1`), with translucent panels, clear form surfaces, and visible hover and keyboard focus states. The workspace header has a terracotta 3D loop with a pause control and a still image for smaller screens or reduced-motion settings.

## Tech stack

- **Frontend** uses HTML, CSS, JavaScript modules, and SVG charts.
- **Backend** uses Supabase Auth and PostgreSQL for authentication, project data, access policies, and workflow operations.
- **Hosting** uses a Node.js development server and a Vercel static build.

## Run locally

Requires Node.js 22 or later.

1. Run `npm ci` and copy `.env.example` to `.env`.
2. Set `SUPABASE_URL` to your project URL and `SUPABASE_PUBLISHABLE_KEY` to its browser publishable key.
3. Apply the SQL migrations in `supabase/migrations/` in order, `001` through `009`, followed by `011`.
4. Add `http://127.0.0.1:4173/account` to the redirect allowlist in Supabase Authentication URL Configuration.
5. Run `npm start` and open the [local workspace](http://127.0.0.1:4173/workspace).

To enable Google sign-in, configure the Google provider in Supabase and register your Supabase Auth callback (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI in Google Cloud. If your OAuth app is in testing, add the intended users to its test audience. [Supabase Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## Verify and deploy

Run `npm test` for automated workflow and account checks. Run `node --env-file=.env build.mjs` to build locally with your Supabase configuration.

Vercel runs `npm run build` and serves `dist/`. Set the same two Supabase environment variables in Vercel. In Supabase Auth, set the Site URL to the production origin and allow the exact production `/account` URL for sign-in and password recovery redirects.

## Project structure

| Path | Contents |
| --- | --- |
| `public/` | Museum replay, account, workspace, exhibit pages, and interface assets |
| `supabase/migrations/` | Database schema, access policies, and project workflow functions |
| `test/` | Automated checks |
| `docs/screenshots/` | Project screenshots |
| `serve.mjs`, `build.mjs`, `vercel.json` | Local server, build, and hosting configuration |
