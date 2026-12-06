# Group Project Museum

**A team workspace that turns finished student projects into shareable portfolio exhibits.**

Student teams can organize assignments, submit evidence of their work, and review contributions in a private workspace. When a project is ready, the owner can select approved work, write a visitor-facing summary, and share an exhibit with recruiters, professors, or hackathon judges.

[Open the live workspace](https://group-project-museum.vercel.app/workspace) to sign in and use the full project dashboard. [Try the sample project](https://group-project-museum.vercel.app/#overview) to explore with demo data.

## Who it helps

| Use case | How it works |
| --- | --- |
| Course and capstone projects | Invite classmates by Account ID, assign work with acceptance criteria, and track deadlines and prerequisites. |
| Team reviews | Teammates submit links with notes. Owners approve work or request revisions, and the team can follow the review history. |
| Portfolio and recruiting | Publish selected contributions with credits and demo links. Visitors can open the exhibit without an account. The owner can revoke its link. |

## Screenshots

| Project workspace | Project museum |
| --- | --- |
| ![Project dashboard with a curved progress chart and upcoming work](docs/screenshots/workspace.jpg) | ![Museum replay showing how the sample team built its project](docs/screenshots/museum.jpg) |

Screenshots use the built-in Campus Atlas sample project. Open **Museum replay** to see the project story or use **Preview as** in the demo workspace to try a different team role.

## Built with

- **Frontend:** HTML, CSS, JavaScript modules, accessible SVG charts, and a dashboard animation that respects reduced-motion preferences.
- **Backend:** Supabase Auth and PostgreSQL. SQL migrations define row-level security and workflows for project membership, submissions, reviews, and publishing.
- **Sharing:** Public exhibits read from a separate snapshot with explicit visitor-facing fields. Revoking an exhibit invalidates its previous URL.
- **Hosting:** Node.js serves the local application. The Vercel build produces static assets and browser configuration.

## Run locally

Requires Node.js 22 or later.

```sh
npm ci
npm start
```

Open [the local demo](http://127.0.0.1:4173/). The demo runs with sample data and stores demo changes in the browser.

For a live workspace, copy `.env.example` to `.env` and configure `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Use the browser publishable key. Apply migrations 001–009 in order, then 011 for public exhibits. Configure the corresponding `/account` redirect in Supabase Auth. For Google sign-in, follow the [Supabase Google provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Verify and build

```sh
npm test
npm run build
```

On Vercel, set the same two Supabase environment variables. The build writes the hosted site to `dist/`. In Supabase Auth, set the hosted Site URL and allow the hosted `/account` callback. The workspace includes in-app notifications. Scheduled email reminders are outside this release.

## Project structure

| Path | Contents |
| --- | --- |
| `public/` | Demo, account, live workspace, public exhibits, and interface assets |
| `supabase/migrations/` | Schema, access policies, and project workflow functions |
| `test/` | Automated workflow and account checks |
| `serve.mjs` and `build.mjs` | Local server and Vercel build |
