const express = require("express");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const db = new Database("aia.sqlite");
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  console.error("Missing JWT_SECRET. Copy .env.example to .env and set a strong secret.");
  process.exit(1);
}

db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    user_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    meeting_time TEXT NOT NULL,
    meeting_link TEXT,
    meeting_type TEXT DEFAULT "group",
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.get("/",(req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

function makeToken(user) {
  return jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
}
function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Please log in again." });
  }
}

app.post("/api/register", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    return res.status(400).json({ error: "Enter your name, a valid email, and a password of at least 8 characters." });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare("INSERT INTO users (name,email,password_hash) VALUES (?,?,?)").run(name, email, hash);
    const user = { id: result.lastInsertRowid, name, email };
    res.json({ token: makeToken(user), user });
  } catch (e) {
    res.status(409).json({ error: "That email may already have an account." });
  }
});

app.post("/api/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  const safeUser = { id: user.id, name: user.name, email: user.email };
  res.json({ token: makeToken(safeUser), user: safeUser });
});

app.get("/api/me", auth, (req, res) => res.json({ user: req.user }));

app.get("/api/messages", auth, (req, res) => {
  const messages = db.prepare("SELECT id,user_id,user_name,body,created_at FROM messages ORDER BY id DESC LIMIT 80").all().reverse();
  res.json({ messages });
});

app.post("/api/messages", auth, (req, res) => {
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 2000) return res.status(400).json({ error: "Message must be between 1 and 2,000 characters." });
  const result = db.prepare("INSERT INTO messages (user_id,user_name,body) VALUES (?,?,?)").run(req.user.id, req.user.name, body);
  const message = db.prepare("SELECT id,user_id,user_name,body,created_at FROM messages WHERE id=?").get(result.lastInsertRowid);
  io.emit("new-message", message);
  res.json({ message });
});

app.get("/api/meetings", auth, (req, res) => {
  const meetings = db.prepare("SELECT id,title,meeting_time,meeting_link,meeting_type FROM meetings WHERE user_id=? ORDER BY meeting_time ASC").all(req.user.id);
  res.json({ meetings });
});

function createRoomName() {
  return "AIA-" + crypto.randomBytes(16).toString("hex");
}
function appBaseUrl(req) {
  return `${req.protocol}://${req.get("host")}`;
}

app.post("/api/meetings", auth, (req, res) => {
  const title = String(req.body.title || "").trim();
  const meetingTime = String(req.body.meeting_time || "").trim();
  const meetingType = req.body.meeting_type === "private" ? "private" : "group";
  if (!title || !meetingTime || Number.isNaN(Date.parse(meetingTime))) {
    return res.status(400).json({ error: "Enter a meeting title and valid date/time." });
  }
  const room = createRoomName();
  const meetingLink = `${appBaseUrl(req)}/call.html?room=${encodeURIComponent(room)}&type=${meetingType}`;
  const result = db.prepare("INSERT INTO meetings (user_id,title,meeting_time,meeting_link,meeting_type) VALUES (?,?,?,?,?)")
    .run(req.user.id, title.slice(0,100), new Date(meetingTime).toISOString(), meetingLink, meetingType);
  const meeting = db.prepare("SELECT id,title,meeting_time,meeting_link,meeting_type FROM meetings WHERE id=?").get(result.lastInsertRowid);
  res.json({ meeting });
});

app.post("/api/calls", auth, (req, res) => {
  const meetingType = req.body.meeting_type === "private" ? "private" : "group";
  const room = createRoomName();
  const meetingLink = `${appBaseUrl(req)}/call.html?room=${encodeURIComponent(room)}&type=${meetingType}`;
  res.json({ room, meeting_link: meetingLink, meeting_type: meetingType });
});

app.post("/api/ai", auth, async (req, res) => {
  const prompt = String(req.body.message || "").trim();
  if (!prompt || prompt.length > 4000) return res.status(400).json({ error: "Enter a message up to 4,000 characters." });
  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({ error: "AI is not connected yet. The site owner must add OPENAI_API_KEY to the server environment." });
  }
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        instructions: "You are AIA Assistant, a helpful, clear and respectful assistant inside the AIA website.",
        input: prompt
      })
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data.error?.message || "AI request failed." });
    const answer = (data.output || []).flatMap(item => item.content || [])
      .filter(part => part.type === "output_text").map(part => part.text).join("\n");
    res.json({ answer: answer || "I couldn't generate a response. Please try again." });
  } catch (e) {
    res.status(500).json({ error: "Could not reach the AI service. Please try again." });
  }
});

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch { next(new Error("Unauthorized")); }
});

server.listen(PORT, () => console.log(`AIA website running on http://localhost:${PORT}`));
