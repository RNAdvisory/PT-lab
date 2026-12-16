// The web page, its script and its styles. Kept separate from the API code.
// The script is served as its own file so the page can use a strict
// Content-Security-Policy (no inline scripts).

export const PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>PT Lab Notes</title>
  <link rel="stylesheet" href="/app.css">
  <script src="/app.js" defer></script>
</head>
<body>
  <main>
    <header>
      <h1>PT Lab Notes</h1>
      <p class="sub">A test app running on Cloudflare Workers.</p>
    </header>

    <form id="note-form">
      <label for="note-text">New note</label>
      <textarea id="note-text" maxlength="1000" rows="3" placeholder="Write something…" required></textarea>
      <div class="row">
        <span id="counter">0 / 1000</span>
        <button type="submit">Add note</button>
      </div>
    </form>

    <p id="status" role="status"></p>
    <ul id="notes"></ul>
    <p id="empty" hidden>No notes yet.</p>
  </main>
</body>
</html>`;

export const APP_JS = `
const form = document.getElementById("note-form");
const input = document.getElementById("note-text");
const list = document.getElementById("notes");
const empty = document.getElementById("empty");
const status = document.getElementById("status");
const counter = document.getElementById("counter");

function showStatus(message) {
  status.textContent = message;
}

async function api(path, options = {}) {
  const res = await fetch(path, options);
  if (!res.ok && res.status !== 204) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Request failed (" + res.status + ")");
  }
  return res.status === 204 ? null : res.json();
}

function render(notes) {
  list.replaceChildren();
  empty.hidden = notes.length > 0;
  for (const note of notes) {
    const li = document.createElement("li");

    const text = document.createElement("p");
    text.textContent = note.text; // textContent: user text is never run as code

    const meta = document.createElement("div");
    meta.className = "meta";
    const time = document.createElement("time");
    time.dateTime = note.created_at;
    time.textContent = new Date(note.created_at).toLocaleString();

    const del = document.createElement("button");
    del.type = "button";
    del.className = "delete";
    del.textContent = "Delete";
    del.addEventListener("click", async () => {
      del.disabled = true;
      try {
        await api("/api/notes/" + note.id, { method: "DELETE" });
        await load();
      } catch (err) {
        showStatus(err.message);
        del.disabled = false;
      }
    });

    meta.append(time, del);
    li.append(text, meta);
    list.append(li);
  }
}

async function load() {
  try {
    const data = await api("/api/notes");
    render(data.notes);
  } catch (err) {
    showStatus(err.message);
  }
}

input.addEventListener("input", () => {
  counter.textContent = input.value.length + " / 1000";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  const button = form.querySelector("button");
  button.disabled = true;
  showStatus("");
  try {
    await api("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    input.value = "";
    counter.textContent = "0 / 1000";
    await load();
  } catch (err) {
    showStatus(err.message);
  } finally {
    button.disabled = false;
  }
});

load();
`;

export const APP_CSS = `
:root { color-scheme: light dark; --accent: #2563eb; --muted: #6b7280; --line: #d1d5db; }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 640px; margin: 0 auto; padding: 2rem 1rem; }
h1 { margin: 0; font-size: 1.6rem; }
.sub { margin: .25rem 0 1.5rem; color: var(--muted); }
label { display: block; font-weight: 600; margin-bottom: .4rem; }
textarea { width: 100%; padding: .6rem; font: inherit; border: 1px solid var(--line); border-radius: 8px; resize: vertical; }
.row { display: flex; justify-content: space-between; align-items: center; margin-top: .5rem; }
#counter { color: var(--muted); font-size: .85rem; }
button { font: inherit; padding: .45rem 1rem; border-radius: 8px; border: 1px solid transparent; cursor: pointer; }
button[type="submit"] { background: var(--accent); color: #fff; }
button:disabled { opacity: .6; cursor: default; }
#status { color: #dc2626; min-height: 1.5rem; }
ul { list-style: none; padding: 0; margin: 0; }
li { border: 1px solid var(--line); border-radius: 8px; padding: .75rem 1rem; margin-bottom: .75rem; }
li p { margin: 0 0 .5rem; white-space: pre-wrap; word-wrap: break-word; }
.meta { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: .85rem; }
.delete { background: transparent; border-color: var(--line); color: inherit; font-size: .85rem; padding: .25rem .7rem; }
#empty { color: var(--muted); }
`;
