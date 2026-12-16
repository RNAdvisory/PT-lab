// PT Lab notes app: a tiny web page plus an API, running on Cloudflare Workers.
//
// Security in brief:
//  - Every page and API call needs the password (HTTP Basic auth). The
//    password lives in a Cloudflare secret, never in this code.
//  - If no password has been set, the app refuses to work ("fails closed").
//  - Changes (add/delete) are only accepted from this site's own pages.
//  - All database queries use placeholders, so text typed by users is never
//    treated as SQL.
//  - Strict browser security headers on every response.

import { PAGE_HTML, APP_JS, APP_CSS } from "./page.js";

const MAX_NOTE_LENGTH = 1000;
const MAX_NOTES = 1000;
const MAX_BODY_BYTES = 10_000;

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cache-Control": "no-store",
};

function respond(body, status = 200, contentType = "application/json; charset=utf-8", extra = {}) {
  const headers = new Headers({ ...SECURITY_HEADERS, ...extra });
  if (body !== null) headers.set("Content-Type", contentType);
  return new Response(body, { status, headers });
}

const json = (data, status = 200) => respond(JSON.stringify(data), status);

// ---------- Password check ----------

async function sha256(text) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

// Compares in constant time so the password can't be guessed by timing replies.
async function passwordMatches(given, expected) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function checkPassword(request, env) {
  if (!env.APP_PASSWORD) {
    return respond(
      "This app has no password set yet. Add the APP_PASSWORD secret in the Cloudflare dashboard.",
      503,
      "text/plain; charset=utf-8",
    );
  }
  const header = request.headers.get("Authorization") || "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const password = decoded.slice(decoded.indexOf(":") + 1);
      if (await passwordMatches(password, env.APP_PASSWORD)) return null; // OK
    } catch {
      // Malformed header: fall through to "unauthorised".
    }
  }
  return respond("Password required.", 401, "text/plain; charset=utf-8", {
    "WWW-Authenticate": 'Basic realm="PT Lab", charset="UTF-8"',
  });
}

// ---------- Database ----------

let schemaReady = null;

// Creates the notes table the first time it's needed.
function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db
      .prepare(
        `CREATE TABLE IF NOT EXISTS notes (
           id         INTEGER PRIMARY KEY AUTOINCREMENT,
           text       TEXT    NOT NULL CHECK (length(text) BETWEEN 1 AND ${MAX_NOTE_LENGTH}),
           created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
         )`,
      )
      .run()
      .catch((err) => {
        schemaReady = null; // retry on the next request
        throw err;
      });
  }
  return schemaReady;
}

// ---------- API ----------

const MAX_SEARCH_LENGTH = 100;

async function listNotes(url, env) {
  const query = (url.searchParams.get("q") || "").trim();
  if (query.length > MAX_SEARCH_LENGTH) {
    return json({ error: `Search must be ${MAX_SEARCH_LENGTH} characters or fewer.` }, 400);
  }

  const { total } = await env.DB.prepare("SELECT COUNT(*) AS total FROM notes").first();

  if (!query) {
    const { results } = await env.DB.prepare(
      "SELECT id, text, created_at FROM notes ORDER BY id DESC LIMIT 200",
    ).all();
    return json({ notes: results, total, query });
  }

  // Search is case-insensitive and matches anywhere in the note. The search
  // text goes in as a placeholder, and %, _ and \ are escaped so they're
  // matched literally instead of acting as wildcards.
  const pattern = "%" + query.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const { results } = await env.DB.prepare(
    "SELECT id, text, created_at FROM notes WHERE text LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 200",
  )
    .bind(pattern)
    .all();
  return json({ notes: results, total, query });
}

async function createNote(request, env) {
  const type = request.headers.get("Content-Type") || "";
  if (!type.startsWith("application/json")) return json({ error: "Send JSON." }, 415);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Too large." }, 413);

  let text;
  try {
    text = JSON.parse(raw).text;
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }
  if (typeof text !== "string") return json({ error: "Note text is required." }, 400);
  text = text.trim();
  if (text.length < 1 || text.length > MAX_NOTE_LENGTH) {
    return json({ error: `Notes must be 1–${MAX_NOTE_LENGTH} characters.` }, 400);
  }

  const { count } = await env.DB.prepare("SELECT COUNT(*) AS count FROM notes").first();
  if (count >= MAX_NOTES) return json({ error: "Note limit reached." }, 409);

  const note = await env.DB.prepare(
    "INSERT INTO notes (text) VALUES (?) RETURNING id, text, created_at",
  )
    .bind(text)
    .first();
  return json(note, 201);
}

async function deleteNote(idText, env) {
  const id = Number(idText);
  if (!Number.isSafeInteger(id) || id < 1) return json({ error: "Bad note id." }, 400);
  const row = await env.DB.prepare("DELETE FROM notes WHERE id = ? RETURNING id").bind(id).first();
  return row ? respond(null, 204) : json({ error: "Note not found." }, 404);
}

// ---------- Router ----------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { method } = request;

    try {
      const denied = await checkPassword(request, env);
      if (denied) return denied;

      // Only accept changes that come from this site's own pages (blocks
      // other websites from submitting requests using your saved password).
      if (method !== "GET" && method !== "HEAD") {
        if (request.headers.get("Origin") !== url.origin) {
          return json({ error: "Request not allowed." }, 403);
        }
      }

      if (method === "GET" && url.pathname === "/") return respond(PAGE_HTML, 200, "text/html; charset=utf-8");
      if (method === "GET" && url.pathname === "/app.js") return respond(APP_JS, 200, "text/javascript; charset=utf-8");
      if (method === "GET" && url.pathname === "/app.css") return respond(APP_CSS, 200, "text/css; charset=utf-8");

      if (url.pathname === "/api/notes") {
        await ensureSchema(env.DB);
        if (method === "GET") return listNotes(url, env);
        if (method === "POST") return createNote(request, env);
        return json({ error: "Method not allowed." }, 405);
      }

      const match = url.pathname.match(/^\/api\/notes\/([^/]+)$/);
      if (match) {
        if (method !== "DELETE") return json({ error: "Method not allowed." }, 405);
        await ensureSchema(env.DB);
        return deleteNote(match[1], env);
      }

      return json({ error: "Not found." }, 404);
    } catch (err) {
      // Log the detail for you (visible in Cloudflare's logs); never show it to visitors.
      console.error(err);
      return json({ error: "Something went wrong." }, 500);
    }
  },
};
