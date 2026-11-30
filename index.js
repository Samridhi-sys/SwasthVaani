"use strict";

/**
 * SwasthVani server
 *  - serves the web app from /public
 *  - GET  /api/status  -> tells the UI whether an AI key is configured
 *  - POST /api/ai      -> runs one of the fixed AI tasks through Groq
 *
 * The Groq key is read from the GROQ_API_KEY environment variable (or a local
 * .env file). It never reaches the browser and is never committed to git.
 * The server starts and serves the full UI even when no key is set.
 */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const prompts = require("./prompts");

// ---------------------------------------------------------------- .env loader
function loadDotEnv(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 1) continue;
      const name = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (/^(".*"|'.*')$/.test(value)) value = value.slice(1, -1);
      if (process.env[name] === undefined || process.env[name] === "") {
        process.env[name] = value;
      }
    }
  } catch (_) {
    /* no .env file: that is fine */
  }
}
loadDotEnv(path.join(__dirname, "..", ".env"));

// ------------------------------------------------------------------- settings
const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const GROQ_URL = process.env.GROQ_API_URL || "https://api.groq.com/openai/v1/chat/completions";
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const MAX_BODY_BYTES = 64 * 1024;
const MAX_INPUT_CHARS = 8000;
const RATE_LIMIT = { windowMs: 60 * 1000, max: 40 };

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function getKey() {
  const key = (process.env.GROQ_API_KEY || "").trim();
  // Ignore the placeholder from .env.example
  if (!key || /^gsk_x+$/i.test(key) || key === "your_groq_api_key_here") return "";
  return key;
}

// ---------------------------------------------------------------- tiny helpers
function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// Very small in-memory rate limiter (per client IP) so a public demo link
// cannot burn through the Groq quota.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip) || { start: now, count: 0 };
  if (now - entry.start > RATE_LIMIT.windowMs) {
    entry.start = now;
    entry.count = 0;
  }
  entry.count += 1;
  hits.set(ip, entry);
  return entry.count > RATE_LIMIT.max;
}
setInterval(() => {
  const cutoff = Date.now() - RATE_LIMIT.windowMs;
  for (const [ip, entry] of hits) if (entry.start < cutoff) hits.delete(ip);
}, RATE_LIMIT.windowMs).unref();

// ------------------------------------------------------------------ Groq call
async function callGroq(system, user) {
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + getKey(),
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  if (response.status === 401) {
    throw Object.assign(new Error("Groq rejected the API key (401). Check GROQ_API_KEY on the server."), { status: 502 });
  }
  if (response.status === 429) {
    throw Object.assign(new Error("Groq rate limit reached - wait a few seconds and retry."), { status: 429 });
  }
  if (!response.ok) {
    throw Object.assign(new Error("Groq error " + response.status), { status: 502 });
  }

  const payload = await response.json();
  try {
    return JSON.parse(payload.choices[0].message.content);
  } catch (_) {
    throw Object.assign(new Error("Groq returned malformed JSON - please retry."), { status: 502 });
  }
}

// ------------------------------------------------------------------ API routes
async function handleAi(req, res) {
  if (!getKey()) {
    return sendJson(res, 503, {
      error: "key_not_set",
      message: "AI key not set. Add GROQ_API_KEY to the server's .env file and restart to enable live analysis.",
    });
  }

  const ip = req.socket.remoteAddress || "unknown";
  if (rateLimited(ip)) {
    return sendJson(res, 429, { error: "rate_limited", message: "Too many requests - please wait a minute." });
  }

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (err) {
    return sendJson(res, err.status || 400, { error: "bad_request", message: err.message || "Invalid JSON body." });
  }

  const system = prompts[body.task];
  if (!system) {
    return sendJson(res, 400, { error: "bad_task", message: "Unknown AI task." });
  }
  const input = typeof body.input === "string" ? body.input : JSON.stringify(body.input || "");
  if (!input.trim()) {
    return sendJson(res, 400, { error: "empty_input", message: "Nothing to analyse." });
  }

  try {
    const result = await callGroq(system, input.slice(0, MAX_INPUT_CHARS));
    return sendJson(res, 200, { result });
  } catch (err) {
    return sendJson(res, err.status || 502, { error: "ai_failed", message: err.message });
  }
}

// ---------------------------------------------------------------- static files
function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  const relative = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = path.normalize(path.join(PUBLIC_DIR, relative));

  // Block path traversal outside /public
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
}

// --------------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  try {
    const route = (req.url || "/").split("?")[0];

    if (req.method === "GET" && route === "/api/status") {
      return sendJson(res, 200, { ai: Boolean(getKey()), model: MODEL });
    }
    if (req.method === "GET" && route === "/healthz") {
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === "POST" && route === "/api/ai") {
      return await handleAi(req, res);
    }
    if (req.method === "GET" || req.method === "HEAD") {
            if (route === "/api/tts") {
        const q = new URL(req.url, "http://localhost").searchParams.get("q") || "";
        const r = await fetch("https://googleapis.com" + encodeURIComponent(q), { headers: { "User-Agent": "Mozilla/5.0" } });
        res.writeHead(200, { "Content-Type": "audio/mpeg" });
        return res.end(Buffer.from(await r.arrayBuffer()));
      }

      return serveStatic(req, res);
    }
    res.writeHead(405);
    res.end("Method not allowed");
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: "server_error", message: "Unexpected server error." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("SwasthVani running on http://localhost:" + PORT);
  console.log(getKey() ? "AI engine: Groq key detected (" + MODEL + ")" : "AI engine: GROQ_API_KEY not set - UI works, AI features show 'key not set'.");
});
