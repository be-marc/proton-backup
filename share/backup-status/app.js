"use strict";

const POLL_MS = 15000;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

function bytes(n) {
  if (n == null) return "–";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function when(epoch) {
  if (!epoch) return "–";
  const date = new Date(epoch * 1000);
  const diff = Math.round((date - Date.now()) / 60000);
  const abs = Math.abs(diff);
  let rel;
  if (abs < 1) rel = "now";
  else if (abs < 60) rel = `${abs} min`;
  else if (abs < 48 * 60) rel = `${Math.round(abs / 60)} h`;
  else rel = `${Math.round(abs / 1440)} days`;
  if (rel !== "now") rel = diff < 0 ? `${rel} ago` : `in ${rel}`;
  return `${date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} (${rel})`;
}

function duration(seconds) {
  if (seconds == null) return "–";
  if (seconds < 60) return `${seconds} s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

function badge(backup) {
  const s = backup.service;
  if (s.active === "activating" || s.active === "active") return ["running", "Running"];
  if (s.result && s.result !== "success") return ["failed", "Last run failed"];
  if (!s.finished) return ["warn", "Never ran"];
  return ["ok", "OK"];
}

function folderView(f, measuring) {
  const name = f.src.split("/").pop();
  if (f.error) {
    return el("div", { class: "folder" },
      el("div", { class: "folder-name" }, name),
      el("div", { class: "small error" }, f.error));
  }
  // Proton counts trashed files and old revisions too, so it can pass 100%.
  const pct = f.local_bytes > 0 ? Math.min(100, (100 * f.remote_bytes) / f.local_bytes) : 100;
  const fill = el("div", { class: "fill" });
  fill.style.width = `${pct}%`;
  const node = el("div", { class: "folder" },
    el("div", { class: "folder-head" },
      el("span", { class: "folder-name" }, name),
      el("span", {}, `${pct.toFixed(1)}%`)),
    el("div", { class: "track" }, fill),
    el("div", { class: "small muted" },
      `${bytes(f.remote_bytes)} of ${bytes(f.local_bytes)} · ${f.remote_items.toLocaleString()} of ${f.local_items.toLocaleString()} items`),
    el("div", { class: "small muted" }, `→ ${f.target}`));
  for (const ex of f.excluded) {
    const where = ex.at_target ? "present at target (uploaded separately)" : "not at target";
    node.append(el("div", { class: "small muted" }, `excluded: ${ex.path.split("/").pop()} (${bytes(ex.bytes)}), ${where}`));
  }
  if (!f.exists) node.append(el("div", { class: "small muted" }, measuring ? "" : "not at target yet"));
  return node;
}

function loginView(login) {
  if (!login) return null;
  const box = el("div", { class: "login small" });
  if (login.running) {
    if (login.url) {
      box.append("Waiting for sign-in. Open ",
        el("a", { href: login.url, target: "_blank", rel: "noopener noreferrer" }, login.url),
        " and sign in to the Proton account.");
    } else {
      box.append("Starting sign-in…");
    }
  } else if (login.succeeded) {
    box.classList.add("ok");
    box.append(`Signed in ${when(login.started)}.`);
  } else {
    box.classList.add("error");
    box.append("Sign-in did not complete.");
  }
  if (!login.running && !login.succeeded && login.log.length) {
    box.append(el("pre", { class: "log" }, login.log.join("\n")));
  }
  return box;
}

function backupView(backup, status) {
  const [cls, label] = badge(backup);
  const s = backup.service;
  const running = cls === "running";
  const facts = el("dl", { class: "facts" });
  const fact = (k, v) => facts.append(el("dt", {}, k), el("dd", {}, v));
  if (running) {
    fact("Running since", when(s.started));
  } else {
    fact("Last run", s.finished ? `${when(s.finished)}, ${s.result === "success" ? "succeeded" : `failed (${s.result}, exit ${s.exit_status})`}` : "–");
    if (s.started && s.finished) fact("Duration", duration(s.finished - s.started));
  }
  fact("Next run", when(backup.timer.next));

  const runButton = el("button", { type: "button" }, running ? "Running…" : "Run now");
  runButton.disabled = running;
  runButton.addEventListener("click", () => start(backup, runButton));

  let loginButton = null;
  if (backup.kind === "proton") {
    const signingIn = status.login && status.login.running;
    // Needed when the session expired: the backup then fails with an authentication error.
    loginButton = el("button", { type: "button", title: "proton-drive auth login" }, signingIn ? "Signing in…" : "Sign in");
    loginButton.disabled = signingIn;
    loginButton.addEventListener("click", () => login(loginButton));
  }

  const card = el("section", { class: "card" },
    el("div", { class: "card-head" },
      el("h2", {}, backup.name),
      el("div", { class: "head-right" }, el("span", { class: `badge ${cls}` }, label), loginButton, runButton)),
    el("div", { class: "small error", id: `error-${backup.id}` }, startErrors[backup.id] || ""),
    backup.kind === "proton" ? loginView(status.login) : null,
    facts,
    el("h3", {}, "Folders"));

  const sizes = backup.sizes;
  if (!sizes) {
    card.append(el("p", { class: "small muted" }, "Measuring…"));
  } else {
    if (sizes.error) card.append(el("p", { class: "small error" }, sizes.error));
    for (const f of sizes.folders) card.append(folderView(f, status.measuring));
  }

  const log = backup.log.map((e) => `${new Date(e.time * 1000).toLocaleString([], { dateStyle: "short", timeStyle: "medium" })}  ${e.message}`).join("\n");
  card.append(el("details", {}, el("summary", {}, `Log (journalctl --user -u ${backup.unit})`), el("pre", { class: "log" }, log || "no entries")));
  return card;
}

function render(status) {
  const jobs = document.getElementById("jobs");
  jobs.replaceChildren();
  if (status.other_jobs.length) {
    const box = el("div", { class: "jobs" });
    for (const job of status.other_jobs) box.append(el("div", { class: "job" }, `Running: ${job.description} (${job.unit})`));
    jobs.append(box);
  }
  document.getElementById("backups").replaceChildren(...status.backups.map((b) => backupView(b, status)));
  const measured = status.measuring ? "measuring sizes…" : `sizes measured ${when(status.sizes_measured)}`;
  document.getElementById("updated").textContent = measured;
  document.getElementById("refresh").disabled = status.measuring;
  // Measure again once a sign-in ends, so errors from the expired session disappear.
  const loginRunning = Boolean(status.login && status.login.running);
  if (wasSigningIn && !loginRunning) load(true);
  wasSigningIn = loginRunning;
  // The sign-in URL appears a moment after the start; do not make the user wait for the next poll.
  clearTimeout(loginPoll);
  if (loginRunning) loginPoll = setTimeout(load, 2000);
}

let loginPoll = null;

let wasSigningIn = false;

async function load(refresh = false) {
  try {
    const response = await fetch(`/api/status${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    render(await response.json());
  } catch (err) {
    document.getElementById("updated").textContent = `cannot reach the status server: ${err.message}`;
  }
}

// Kept across re-renders so a failed start stays visible until the next attempt.
const startErrors = {};

async function start(backup, button) {
  button.disabled = true;
  button.textContent = "Starting…";
  delete startErrors[backup.id];
  try {
    const response = await fetch(`/api/start/${backup.id}`, {
      method: "POST",
      headers: { "X-Backup-Status": "1" },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      startErrors[backup.id] = `Could not start: ${body.error || `HTTP ${response.status}`}`;
    }
  } catch (err) {
    startErrors[backup.id] = `Could not start: ${err.message}`;
  }
  await load();
}

async function login(button) {
  button.disabled = true;
  button.textContent = "Starting…";
  delete startErrors.proton;
  try {
    const response = await fetch("/api/login", { method: "POST", headers: { "X-Backup-Status": "1" } });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      startErrors.proton = `Could not start sign-in: ${body.error || `HTTP ${response.status}`}`;
    }
  } catch (err) {
    startErrors.proton = `Could not start sign-in: ${err.message}`;
  }
  await load();
}

document.getElementById("refresh").addEventListener("click", () => load(true));
load();
setInterval(load, POLL_MS);
