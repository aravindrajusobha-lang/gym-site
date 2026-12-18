# Body Care Gym

A small website for Body Care Gym with a member portal and a Node.js API.

## Project layout

- `frontend/` contains the website pages, styles, scripts, and image assets.
- `backend/server.js` serves the website and API routes.
- `backend/data/` stores contact submissions in JSON Lines format.
- `package.json` contains the development and production start commands.

## Run locally

1. Install Node.js, then run `npm install` from the project root.
2. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` if you want member registration and login enabled.
3. Set a private `OWNER_PASSWORD` in `backend/.env` to enable the gym owner dashboard.
4. In one terminal run `npm run dev:api`; in another run `npm run dev`.
5. Open `http://localhost:5173`. The owner dashboard is at `http://localhost:5173/owner`.

The public programs and membership plans work without MongoDB. Member accounts require a MongoDB connection. Contact form submissions are written to `backend/data/contact-messages.jsonl`.
The owner dashboard requires `OWNER_PASSWORD`; member totals and recent signups require MongoDB. Inquiry counts come from the local contact submissions file.
Membership buttons open registration with the selected plan. Registration records a demo payment choice: UPI and card are simulated without charging money, while cash at the gym remains pending. The member portal shows the member's current plan and payment status; the separate owner dashboard shows plans, demo payment counts, and demo revenue.

## Member confirmation messages

When a member registers using a simulated UPI/card payment, the API can send a confirmation email through Resend and an SMS through Twilio. The payment is still only a demo; no money is charged. Cash-at-gym memberships remain pending and do not receive a paid confirmation.

Configure these values in `backend/.env`, then restart `npm run dev:api`:

- Email: `RESEND_API_KEY` and `RESEND_FROM`. Verify your sending domain/address in Resend before using it as `RESEND_FROM`.
- SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER` from your Twilio account. Members must enter their phone in international format, such as `+91...`.

Each channel is optional. The registration still succeeds if delivery is not configured or a provider fails; the member portal reports each channel's result. Keep `backend/.env` private and never commit provider credentials.

## Deploy the frontend and API separately

Vercel hosts the Vite frontend, while `backend/server.js` must run as a Node web service (for example, on Render). The Vite `/api` proxy only works during local development. Set `VITE_API_BASE_URL` in Vercel to the backend's public HTTPS URL (for example, `https://your-api.onrender.com`) and redeploy the frontend. Set `FRONTEND_ORIGINS` in the backend service to the exact deployed Vercel origin (for example, `https://your-site.vercel.app`); include any preview origins you need, comma-separated. Keep `VITE_API_BASE_URL` blank locally to continue using the Vite proxy.

The membership page includes local plan data so its cards can still render while the API is unavailable. Registration, sign-in, contact submissions, and the owner dashboard still require a healthy deployed backend and MongoDB connection.

## Gym image

Place the gym photo at `frontend/assets/images/gym.jpeg`. The About section uses this project-relative path.
