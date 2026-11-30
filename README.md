# SwasthVani – OPD Clinical Co-Pilot

A real-time voice co-pilot for Indian hospital OPDs. It listens to Tamil / Tanglish patient speech, turns it into a structured clinical summary with red flags, and converts the doctor's English/Hindi prescription into a dual output: an English Rx for the case sheet and a simple Tamil care guide that can be played aloud.

> SwasthVani is a clinical communication aid. Doctors must verify all transcribed notes and prescriptions before clinical use.

## Features

- **Patient Listen** – Tamil / Tanglish complaint (typed, Wispr Flow dictation, or browser mic) → chief complaint, duration, associated symptoms and **red-flag alerts**. Understands Chennai idioms such as *nenju erichal* and *neer kaduppu* clinically, not literally.
- **Doctor Consult & Rx** – AI-suggested Tamil follow-up questions with audio, plus a **two-way Q&A loop**: the doctor types or speaks a question in English/Hindi, it is translated to spoken Tamil, and the patient's Tamil reply is translated back to clinical English and used to update the pinned summary and red flags.
- **Dual OPD Slip** – English Rx for the pharmacist and a Tamil patient guide (morning / afternoon / night, before / after food) with one-tap audio and print.
- Ward Noise Filter toggle, one-click sample cases, "Next Patient" reset.

## Quick start (Docker)

```bash
git clone <your-repo-url>
cd swasthvani
docker compose up --build
```

Open <http://localhost:3000>. The app starts and shows its main screen **without any secret key**.

### Enabling live AI

AI features (triage, prescription parsing, Q&A translation) call [Groq](https://console.groq.com/keys) from the **server**, so the key is never exposed in the browser or committed to git.

```bash
cp .env.example .env      # then edit .env and set GROQ_API_KEY=gsk_...
docker compose up --build
```

If `GROQ_API_KEY` is not set, the UI works normally and AI buttons show an *"AI key not set"* message.

## Run without Docker

Requires Node.js 18+ (no `npm install` needed, there are no dependencies).

```bash
cp .env.example .env
npm start
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | _(empty)_ | Groq API key used by the server. Optional for startup. |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | Groq model (JSON mode). |
| `PORT` | `3000` | Port the server listens on. |

## Project structure

```
server/index.js    HTTP server: static files, /api/status, /api/ai (Groq proxy, rate-limited)
server/prompts.js  System prompts for triage, Rx parsing, question translation, reply analysis
public/index.html  App shell (React 18 + Tailwind from CDN, no build step)
public/app.js      UI and voice logic
public/styles.css  "Clinical Daylight" theme
Dockerfile, docker-compose.yml, .env.example
```

## How it works

1. The browser sends one of four fixed tasks (`triage`, `rx`, `question`, `reply`) to `POST /api/ai`.
2. The server adds the matching system prompt and the Groq key, calls `llama-3.3-70b-versatile` in JSON mode, and returns the parsed result.
3. Tamil speech output uses the browser's Tamil voice (Chrome/Edge) with an audio fallback.

## Browser notes

Use Chrome or Edge for Tamil speech recognition and Tamil voice playback. Wispr Flow users can simply click any text box and dictate with their hotkey.

## Security

- `.env` is git-ignored; never commit a real key.
- The browser can only trigger the four fixed tasks, so the key cannot be used as a general proxy. Requests are rate-limited per IP.
