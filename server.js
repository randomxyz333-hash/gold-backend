const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const axios = require("axios");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(require("cors")());

// =====================
// 🔐 ADMIN SECURITY KEY
// =====================
const ADMIN_SECRET = "CHANGE_THIS_SECRET_123";

// middleware
function adminAuth(req, res, next) {
  if (req.headers["x-admin-key"] !== ADMIN_SECRET) {
    return res.status(403).json({ error: "Unauthorized" });
  }
  next();
}

// =====================
// PRICE STATE (INR per 10g)
// =====================
let apiPrice = 6200;        // real market price
let currentPrice = 6200;    // engine price

// modes: auto | moving | hold
let mode = "auto";
let targetPrice = currentPrice;

let duration = 60;
let secondsPassed = 0;
let step = 0;

let isPaused = false;

// =====================
// FETCH MARKET PRICE (ALWAYS RUNS)
// =====================
setInterval(async () => {
  try {
    const res = await axios.get("https://api.gold-api.com/price/XAU");

    const usd = res.data.price;
    const USD_TO_INR = 83;
    const GRAMS_PER_OUNCE = 31.1035;

    apiPrice = (usd * USD_TO_INR / GRAMS_PER_OUNCE) * 10;

  } catch {
    console.log("Market API error");
  }
}, 10000);

// =====================
// PRICE ENGINE (1 SECOND)
// =====================
setInterval(() => {

  if (isPaused) {
    io.emit("priceUpdate", Math.round(currentPrice));
    return;
  }

  if (mode === "moving") {
    if (secondsPassed < duration) {
      currentPrice += step + (Math.random() - 0.5) * 1.5;
      secondsPassed++;
    } else {
      currentPrice = targetPrice;
      mode = "hold";
    }
  }

  else if (mode === "hold") {
    currentPrice += (targetPrice - currentPrice) * 0.1;
    currentPrice += (Math.random() - 0.5) * 10;

    const RANGE = 100;
    currentPrice = Math.max(
      targetPrice - RANGE,
      Math.min(targetPrice + RANGE, currentPrice)
    );
  }

  else {
    currentPrice += (apiPrice - currentPrice) * 0.1;
    currentPrice += (Math.random() - 0.5) * 1;

    const MAX = 150;
    currentPrice = Math.max(
      apiPrice - MAX,
      Math.min(apiPrice + MAX, currentPrice)
    );
  }

  currentPrice = Math.round(currentPrice);
  io.emit("priceUpdate", currentPrice);

}, 1000);

// =====================
// PUBLIC ROUTE
// =====================
app.get("/price", (req, res) => {
  res.json({
    displayPrice: Math.round(currentPrice),
    marketPrice: Math.round(apiPrice),
    mode,
    paused: isPaused
  });
});

// =====================
// 🔐 ADMIN ROUTES
// =====================
app.post("/set-target", adminAuth, (req, res) => {
  if (isPaused) return res.status(400).json({ error: "Paused" });

  const price = Number(req.body.price);
  const time = Number(req.body.time);
  const unit = req.body.unit;

  if (!price || !time) return res.status(400).json({ error: "Bad input" });

  targetPrice = price;
  secondsPassed = 0;

  duration =
    unit === "hours" ? time * 3600 :
    unit === "minutes" ? time * 60 :
    time;

  step = (targetPrice - currentPrice) / duration;
  mode = "moving";

  res.json({ status: "moving" });
});

app.post("/release", adminAuth, (req, res) => {
  mode = "auto";
  res.json({ status: "auto" });
});

app.post("/pause", adminAuth, (req, res) => {
  isPaused = true;
  res.json({ status: "paused" });
});

app.post("/resume", adminAuth, (req, res) => {
  isPaused = false;
  mode = "auto";
  res.json({ status: "resumed" });
});

// =====================
server.listen(3000, () => {
  console.log("Server running at http://localhost:3000");
});
