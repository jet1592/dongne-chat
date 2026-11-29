const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e4 });

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/healthz", (req, res) => res.send("ok"));
app.get("/robots.txt", (req, res) => res.type("text/plain").send("User-agent: *\nAllow: /\nSitemap: https://dongne-chat.onrender.com/sitemap.xml\n"));
app.get("/sitemap.xml", (req, res) => res.type("application/xml").send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://dongne-chat.onrender.com/</loc></url></urlset>'));


const BAD = /시발|씨발|병신/g; // 필요하면 단어를 더 추가하세요

const hist = new Map(); // 방 이름 -> 최근 메시지 (서버 메모리에만 저장)
function pushHist(room, m) {
  let a = hist.get(room);
  if (!a) {
    a = [];
    hist.set(room, a);
    if (hist.size > 3000) hist.delete(hist.keys().next().value);
  }
  a.push(m);
  if (a.length > 50) a.shift();
}
function getHist(room) {
  const cut = Date.now() - 864e5; // 24시간
  return (hist.get(room) || []).filter((m) => m.ts > cut).map((m) => ({ n: m.n, t: m.t }));
}

function cleanRegion(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!s || !/^[가-힣a-zA-Z0-9() ]+$/.test(s)) return null;
  return s.replace(/ /g, "");
}

function sendCount(room, minus = 0) {
  const size = (io.sockets.adapter.rooms.get(room)?.size || 0) - minus;
  io.to(room).emit("count", Math.max(size, 0));
}

io.on("connection", (socket) => {
  const nick = "익명" + Math.floor(1000 + Math.random() * 9000);
  let room = null;
  let last = 0;

  socket.on("join", (raw, ack) => {
    const name = cleanRegion(raw);
    if (!name) return ack && ack({ ok: false });
    if (room) {
      const old = room;
      socket.leave(old);
      room = null;
      sendCount(old);
    }
    room = "r:" + name;
    socket.join(room);
    sendCount(room);
    if (ack) ack({ ok: true, nick, id: socket.id, hist: getHist(room) });
  });

  socket.on("msg", (t) => {
    if (!room || typeof t !== "string") return;
    const now = Date.now();
    if (now - last < 800) return; // 도배 방지
    last = now;
    t = t.trim().slice(0, 200).replace(BAD, "**");
    if (!t) return;
    pushHist(room, { n: nick, t, ts: now });
    io.to(room).emit("msg", { n: nick, t, s: socket.id });
  });

  socket.on("disconnecting", () => {
    if (room) sendCount(room, 1);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("listening on " + PORT));
