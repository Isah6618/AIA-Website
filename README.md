# AIA website starter   

AIA includes:
- Account registration and login
- Shared member chat (updates live while users are connected)
- Meeting scheduling with generated video-room invite links
- Instant private one-to-one and group video calls powered by Jitsi Meet
- AI assistant endpoint connected to the OpenAI Responses API

## Run locally
1. Install Node.js 18 or newer.
2. In this folder, run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set a long random `JWT_SECRET`.
5. Add your OpenAI API key to `OPENAI_API_KEY` to enable AI. Keep this key private and only on the server.
6. Run `npm start`.
7. Open `http://localhost:3000`.

## Important deployment notes
This is a starter application, not yet a production-hardened service. Use HTTPS, persistent disk/database storage, backups, rate limiting, email verification, password reset, moderation/reporting, and secure hosting before inviting the public.

Video calls use the Jitsi Meet External API. AIA generates hard-to-guess room names for private one-to-one and group calls. This starter uses the public Jitsi service; anyone who obtains a room link may be able to join. For stronger access control, use a managed Jitsi deployment with authentication and room moderation. Video calls require HTTPS and browser camera/microphone permission.

Do not upload `.env` or expose your OpenAI API key in frontend files. Static-only hosting such as a simple HTML upload host cannot run this Node.js backend. Deploy the whole project to a Node.js-capable host.
