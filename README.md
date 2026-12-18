# Body Care Gym

A small website for Body Care Gym with a member portal and a Node.js API.

## Project layout

- `frontend/` contains the website pages, styles, scripts, and image assets.
- `backend/server.js` serves the website and API routes.
- `backend/data/` stores contact submissions in JSON Lines format.
- `package.json` contains the development and production start commands.

## Run locally

1. Install Node.js, then run `npm install` from the project root.
2. Copy `.env.example` to `.env` and set `MONGODB_URI` if you want member registration and login enabled.
3. Set a private `OWNER_PASSWORD` in `.env` to enable the gym owner dashboard.
4. In one terminal run `npm run dev:api`; in another run `npm run dev`.
5. Open `http://localhost:5173`. The owner dashboard is at `http://localhost:5173/owner`.

The public programs and membership plans work without MongoDB. Member accounts require a MongoDB connection. Contact form submissions are written to `backend/data/contact-messages.jsonl`.
The owner dashboard requires `OWNER_PASSWORD`; member totals and recent signups require MongoDB. Inquiry counts come from the local contact submissions file.

## Gym image

Place the gym photo at `frontend/assets/images/gym.jpeg`. The About section uses this project-relative path.
