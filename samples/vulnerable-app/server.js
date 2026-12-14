// ⚠️ INTENTIONALLY VULNERABLE: test target for secreview. Never deploy this.
const express = require("express");
const sqlite3 = require("sqlite3");
const crypto = require("crypto");
const { exec } = require("child_process");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const db = new sqlite3.Database("app.db");
const JWT_SECRET = "supersecret123";
const PAYMENT_API_KEY = "demo-payment-key-1234567890abcdef-NOT-REAL";

// Login
app.post("/login", (req, res) => {
  const { username, password } = req.body;
  const hash = crypto.createHash("md5").update(password).digest("hex");
  const sql = "SELECT * FROM users WHERE username = '" + username + "' AND password = '" + hash + "'";
  db.get(sql, (err, user) => {
    if (user) {
      res.cookie("session", user.id);
      res.redirect(req.query.next || "/");
    } else {
      console.log("Failed login", username, password);
      res.status(401).send("Invalid login");
    }
  });
});

// Search page
app.get("/search", (req, res) => {
  const q = req.query.q || "";
  res.send(`<h1>Results for ${q}</h1>`);
});

// Get any user's profile
app.get("/api/users/:id", (req, res) => {
  db.get("SELECT id, username, email, address FROM users WHERE id = ?", [req.params.id], (err, user) => {
    res.json(user);
  });
});

// Network check tool
app.get("/ping", (req, res) => {
  exec("ping -c 1 " + req.query.host, (err, stdout) => res.send(stdout));
});

// Download uploaded files
app.get("/files", (req, res) => {
  const file = path.join(__dirname, "uploads", req.query.name);
  res.send(fs.readFileSync(file));
});

app.listen(3000);
