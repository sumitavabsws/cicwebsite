// Packet Runner: a canvas endless runner. Every sprite is drawn in code, with no assets.
// The engine owns drawing and physics. Input and UI live in PacketRunnerModal.

const GY = 200; // ground line, in logical pixels
const LH = 240; // logical canvas height; width follows the stage's aspect ratio
const PU = 28; // power-up size

const PALETTES = {
  light: { ink: "#172554", acc: "#ff2e7e", soft: "#cbdcf2", card: "#ffffff", mut: "#475569" },
  dark: { ink: "#e0f2fe", acc: "#ff4d94", soft: "#1e3a5f", card: "#0f172a", mut: "#94a3b8" },
};

export const TIPS = {
  wall: ["Blocked by the firewall", "Firewalls keep the campus network safe. Need a site or port opened? Raise a ticket with CIC."],
  bug: ["Malware got you", "Keep your OS and antivirus up to date, and install software only from trusted sources."],
  hook: ["Hooked by phishing", "CIC will never ask for your password. Check the sender before you click any link."],
  spam: ["Buried in spam", "Report suspicious mail, and never open attachments you weren't expecting."],
  hole: ["Packet lost", "Flaky connection? Try a wired port, or report the outage to CIC."],
};

export const TRACK_ITEMS = {
  dodge: [
    { kind: "wall", name: "Firewall", text: "Jump over it. Some are tall, some come in pairs." },
    { kind: "bug", name: "Malware bug", text: "Jump over it." },
    { kind: "hole", name: "Packet-loss gap", text: "Jump across, or you fall through. From 40 MB." },
    { kind: "hook", name: "Phishing hook", text: "Duck under it. Jumping into it is a trap. From 90 MB." },
    { kind: "spam", name: "Spam mail", text: "Duck. It flies faster than the track. From 150 MB." },
  ],
  grab: [
    { kind: "shield", name: "VPN shield", text: "5 seconds of immunity: tunnel through anything." },
    { kind: "ticket", name: "Support ticket", text: "An extra life, up to 3." },
    { kind: "sweep", name: "Antivirus scan", text: "Wipes out every threat on screen." },
    { kind: "ntp", name: "NTP time sync", text: "Slows the world down for 5 seconds." },
    { kind: "zip", name: "ZIP compression", text: "Shrinks you for 6 seconds, small enough to slip under hooks and spam." },
  ],
};

// Weighted draw for power-ups; lives and immunity are a little more common.
const POWER_UPS = ["shield", "shield", "ticket", "ticket", "sweep", "ntp", "ntp", "zip", "zip"];

const MILESTONES = [
  "100 MB delivered: the campus backbone salutes you",
  "200 MB: after-midnight speeds unlocked",
  "300 MB: faster than hall Wi-Fi at 9 pm",
  "400 MB: you should be running the data centre",
];

function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const themeColors = () => (document.documentElement.classList.contains("dark") ? PALETTES.dark : PALETTES.light);

/* ---------- sprites: g = { c: context, C: palette, t: frame clock } ---------- */

function drawPlayer(g, x, y, duck, shield, blink) {
  const { c, C, t } = g;
  c.save();
  if (blink && Math.floor(t / 5) % 2) c.globalAlpha = 0.35;
  c.fillStyle = C.soft;
  if (y >= GY - 1) { c.beginPath(); c.ellipse(x + 17, GY + 3, 16, 3, 0, 0, 7); c.fill(); }
  const bw = duck ? 42 : 34, bh = duck ? 19 : 30, bx = duck ? x - 3 : x, by = y - (duck ? 22 : 36);
  c.strokeStyle = C.ink; c.lineWidth = 3; c.lineCap = "round";
  const ph = Math.floor(t / 4) % 2, lg = duck ? 3 : 6;
  c.beginPath();
  c.moveTo(bx + 10, by + bh - 1); c.lineTo(bx + 10 + (ph ? -3 : 2), by + bh + lg);
  c.moveTo(bx + bw - 10, by + bh - 1); c.lineTo(bx + bw - 10 + (ph ? 2 : -3), by + bh + lg);
  c.stroke();
  rr(c, bx, by, bw, bh, 7); c.fillStyle = C.acc; c.fill();
  c.fillStyle = "rgba(255,255,255,.28)"; rr(c, bx + 3, by + 2, bw - 6, 4, 2); c.fill();
  c.strokeStyle = "rgba(255,255,255,.7)"; c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(bx + 4, by + 7); c.lineTo(bx + bw / 2 - 3, by + bh * 0.55); c.lineTo(bx + bw - 14, by + 7); c.stroke();
  const ex = bx + bw - 9, ey = by + (duck ? 8 : 11);
  c.fillStyle = "#fff"; c.beginPath(); c.arc(ex, ey, duck ? 4 : 5, 0, 7); c.fill();
  c.fillStyle = "#06222e"; c.beginPath(); c.arc(ex + 1.2, ey + 0.5, 2.3, 0, 7); c.fill();
  if (shield) {
    c.strokeStyle = C.acc; c.lineWidth = 2.5; c.setLineDash([6, 5]); c.lineDashOffset = -t; c.globalAlpha = 0.9;
    c.beginPath(); c.arc(bx + bw / 2, by + bh / 2 + 2, 32, 0, 7); c.stroke(); c.setLineDash([]);
    c.globalAlpha = 0.1; c.fillStyle = C.acc; c.fill();
  }
  c.restore();
}

function drawWall(g, x, w, h) {
  const { c, C, t } = g, y = GY - h;
  c.save();
  c.fillStyle = C.ink; c.fillRect(x, y, w, h);
  c.strokeStyle = C.card; c.lineWidth = 1.5; c.beginPath();
  for (let r = 0, yy = y + 9; yy < GY; yy += 9, r++) {
    c.moveTo(x, yy); c.lineTo(x + w, yy);
    for (let xx = x + (r % 2 ? 6 : 12); xx < x + w; xx += 12) { c.moveTo(xx, yy - 9); c.lineTo(xx, yy); }
  }
  c.stroke();
  c.fillStyle = C.acc;
  const n = Math.max(2, Math.round(w / 12));
  for (let i = 0; i < n; i++) {
    const fx = x + 3 + (i * (w - 6)) / (n - 1), fh = 7 + ((i * 5 + Math.floor(t / 6)) % 3) * 3;
    c.beginPath(); c.moveTo(fx - 4, y); c.quadraticCurveTo(fx - 1, y - fh * 0.6, fx, y - fh);
    c.quadraticCurveTo(fx + 2, y - fh * 0.5, fx + 4, y); c.fill();
  }
  c.restore();
}

function drawBug(g, x) {
  const { c, C, t } = g, ph = Math.floor(t / 4) % 2;
  c.save();
  c.strokeStyle = C.ink; c.lineWidth = 2; c.lineCap = "round"; c.beginPath();
  for (let i = 0; i < 3; i++) { const lx = x + 9 + i * 7, o = (i + ph) % 2 ? 3 : -3; c.moveTo(lx, GY - 8); c.lineTo(lx + o, GY); }
  c.moveTo(x + 3, GY - 17); c.lineTo(x - 4, GY - 24); c.moveTo(x + 6, GY - 18); c.lineTo(x + 2, GY - 27);
  c.stroke();
  c.fillStyle = C.ink;
  c.beginPath(); c.ellipse(x + 17, GY - 11, 13, 9, 0, 0, 7); c.fill();
  c.beginPath(); c.arc(x + 4, GY - 12, 6, 0, 7); c.fill();
  c.strokeStyle = C.card; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x + 17, GY - 19); c.lineTo(x + 17, GY - 3); c.stroke();
  c.fillStyle = C.acc; c.beginPath(); c.arc(x + 2, GY - 13, 1.8, 0, 7); c.fill();
  c.restore();
}

function drawHook(g, x) {
  const { c, C } = g;
  c.save();
  c.strokeStyle = C.ink; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 12, -10); c.lineTo(x + 12, 146); c.stroke();
  c.lineWidth = 3; c.lineCap = "round"; c.beginPath();
  c.moveTo(x + 12, 146); c.lineTo(x + 12, 160); c.arc(x + 6, 160, 6, 0, Math.PI); c.lineTo(x - 3, 154); c.stroke();
  rr(c, x - 2, 154, 28, 17, 4); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 2; c.stroke();
  c.fillStyle = C.acc; c.font = "700 12px Inter, system-ui, sans-serif"; c.textAlign = "center"; c.fillText("***", x + 12, 167);
  c.restore();
}

function drawSpam(g, x, y) {
  const { c, C, t } = g, f = Math.floor(t / 5) % 2;
  c.save();
  c.fillStyle = C.soft; c.beginPath();
  c.ellipse(x + 10, y - (f ? 4 : 1), 9, f ? 5 : 3, -0.4, 0, 7); c.ellipse(x + 22, y - (f ? 4 : 1), 9, f ? 5 : 3, 0.4, 0, 7); c.fill();
  rr(c, x, y, 32, 19, 3); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 2; c.stroke();
  c.beginPath(); c.moveTo(x + 1, y + 1); c.lineTo(x + 16, y + 11); c.lineTo(x + 31, y + 1); c.stroke();
  c.fillStyle = C.acc; c.font = "700 8px Inter, system-ui, sans-serif"; c.textAlign = "center"; c.fillText("SPAM", x + 16, y + 18);
  c.restore();
}

function drawHole(g, x, w) {
  const { c, C, t } = g;
  c.save();
  c.fillStyle = C.ink; c.beginPath(); c.moveTo(x, GY);
  for (let i = 0; i <= 6; i++) c.lineTo(x + (w * i) / 6, GY + 14 + (i % 2 ? 6 : 0));
  c.lineTo(x + w, GY); c.fill();
  c.fillStyle = C.acc; c.font = "700 11px Inter, system-ui, sans-serif"; c.textAlign = "center";
  for (let i = 0; i < 3; i++) {
    const yy = GY + 4 + ((t * 0.6 + i * 9) % 26);
    c.globalAlpha = Math.max(0, 1 - (yy - GY) / 26);
    c.fillText(i % 2 ? "1" : "0", x + (w * (i + 1)) / 4, yy);
  }
  c.restore();
}

function label(c, text, x, y, size) {
  c.fillStyle = "#fff"; c.font = `700 ${size}px Inter, system-ui, sans-serif`;
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, x, y);
}

// Power-ups are drawn in a PU x PU box with its top-left corner at (x, y).
const POWER_UP_SPRITES = {
  shield(g, x, y) {
    const { c, C } = g;
    c.beginPath(); c.moveTo(x + 1, y + 3); c.lineTo(x + 14, y); c.lineTo(x + 27, y + 3); c.lineTo(x + 27, y + 13);
    c.quadraticCurveTo(x + 27, y + 24, x + 14, y + 28); c.quadraticCurveTo(x + 1, y + 24, x + 1, y + 13); c.closePath();
    c.fillStyle = C.acc; c.fill(); label(c, "VPN", x + 14, y + 13, 9);
  },
  ticket(g, x, y) {
    const { c, C } = g;
    rr(c, x, y + 5, 28, 19, 4); c.fillStyle = C.card; c.fill(); c.strokeStyle = C.acc; c.lineWidth = 2.5; c.stroke();
    c.setLineDash([2, 3]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(x + 8, y + 7); c.lineTo(x + 8, y + 22); c.stroke(); c.setLineDash([]);
    c.lineWidth = 2.5; c.lineCap = "round"; c.beginPath(); c.moveTo(x + 13, y + 14); c.lineTo(x + 17, y + 18); c.lineTo(x + 24, y + 10); c.stroke();
  },
  sweep(g, x, y) {
    const { c, C, t } = g;
    c.fillStyle = C.acc; c.beginPath(); c.arc(x + 14, y + 14, 13.5, 0, 7); c.fill();
    c.strokeStyle = "rgba(255,255,255,.75)"; c.lineWidth = 2; c.lineCap = "round";
    c.beginPath(); c.arc(x + 14, y + 14, 10, t / 8, t / 8 + 1.8); c.stroke();
    label(c, "AV", x + 14, y + 14.5, 10);
  },
  ntp(g, x, y) {
    const { c, C, t } = g, cx = x + 14, cy = y + 14, a = t / 10;
    c.fillStyle = C.card; c.strokeStyle = C.acc; c.lineWidth = 3;
    c.beginPath(); c.arc(cx, cy, 12.5, 0, 7); c.fill(); c.stroke();
    c.strokeStyle = C.ink; c.lineWidth = 2; c.lineCap = "round"; c.beginPath();
    c.moveTo(cx, cy); c.lineTo(cx, cy - 7);
    c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9); c.stroke();
    c.fillStyle = C.acc; c.beginPath(); c.arc(cx, cy, 2, 0, 7); c.fill();
  },
  zip(g, x, y) {
    const { c, C } = g;
    rr(c, x, y + 3, 28, 22, 5); c.fillStyle = C.acc; c.fill();
    c.strokeStyle = "rgba(255,255,255,.8)"; c.lineWidth = 1.5; c.beginPath();
    for (let i = 0; i < 6; i++) { c.moveTo(x + 4 + i * 4, y + 7); c.lineTo(x + 6 + i * 4, y + 10); }
    c.stroke(); label(c, "ZIP", x + 14, y + 17, 9);
  },
};

/* ---------- legend icons ---------- */

// Draws one track item into a small canvas, using the same art as the game.
export function drawTrackIcon(canvas, kind) {
  const w = canvas.clientWidth || 56, h = canvas.clientHeight || 44, dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext("2d");
  const g = { c, C: themeColors(), t: 8 };
  const s = Math.min(w / 72, h / 56);
  c.setTransform(dpr * s, 0, 0, dpr * s, (dpr * (w - 72 * s)) / 2, (dpr * (h - 56 * s)) / 2);
  c.clearRect(0, 0, 72, 56);
  c.save();
  if (kind === "wall") { c.translate(0, 50 - GY); drawWall(g, 24, 24, 40); }
  else if (kind === "bug") { c.translate(0, 46 - GY); drawBug(g, 22); }
  else if (kind === "hole") {
    c.translate(0, 30 - GY);
    c.strokeStyle = g.C.ink; c.lineWidth = 2; c.beginPath();
    c.moveTo(0, GY); c.lineTo(14, GY); c.moveTo(58, GY); c.lineTo(72, GY); c.stroke();
    drawHole(g, 14, 44);
  }
  else if (kind === "hook") { c.translate(0, 48 - 172); drawHook(g, 24); }
  else if (kind === "spam") { c.translate(0, 22 - 154); drawSpam(g, 20, 154); }
  else if (POWER_UP_SPRITES[kind]) { c.translate(22, 14); POWER_UP_SPRITES[kind](g, 0, 0); }
  c.restore();
}

/* ---------- game ---------- */

export function createPacketRunner({ canvas, stage, onOver }) {
  const cx = canvas.getContext("2d");
  const g = { c: cx, C: themeColors(), t: 0 };
  let W = 800, scale = 1, dpr = 1;
  let st = "ready", t = 0, dist = 0, score = 0, sp = 6, obs = [], fx = [], gap = 520, p = null;
  let lives = 1, shieldT = 0, slowT = 0, zipT = 0, inv = 0, best = 0, last = 0, milestone = 0;
  let flash = "", flashT = 0, jumpBuf = 0, duckHeld = false, raf = 0;

  /* scenery */
  function skyline(bx) {
    const c = cx;
    c.fillRect(bx + 10, GY - 46, 50, 46); c.fillRect(bx + 60, GY - 30, 40, 30);
    c.fillRect(bx + 110, GY - 86, 22, 86);
    c.beginPath(); c.moveTo(bx + 105, GY - 86); c.lineTo(bx + 121, GY - 106); c.lineTo(bx + 137, GY - 86); c.fill();
    c.fillRect(bx + 132, GY - 40, 70, 40);
    c.beginPath(); c.arc(bx + 232, GY - 38, 24, Math.PI, 0); c.fill();
    c.fillRect(bx + 208, GY - 38, 48, 38); c.fillRect(bx + 266, GY - 58, 34, 58);
    c.save(); c.fillStyle = g.C.card; c.beginPath(); c.arc(bx + 121, GY - 72, 5, 0, 7); c.fill(); c.restore();
  }

  function scenery() {
    const c = cx, C = g.C;
    c.fillStyle = C.soft;
    const s1 = dist * 0.15;
    for (let i = Math.floor(s1 / 320) - 1; i * 320 - s1 < W + 20; i++) skyline(i * 320 - s1);
    const s2 = dist * 0.5;
    c.save(); c.strokeStyle = C.ink; c.globalAlpha = 0.3; c.lineWidth = 1.5;
    for (let i = Math.floor(s2 / 260) - 1; i * 260 - s2 < W + 20; i++) {
      const x = i * 260 - s2;
      c.fillStyle = C.ink; c.fillRect(x, GY - 74, 3, 74); c.fillRect(x - 8, GY - 72, 19, 2);
      c.beginPath(); c.moveTo(x + 1, GY - 70); c.quadraticCurveTo(x + 131, GY - 50, x + 261, GY - 70); c.stroke();
      const f = (((t * 0.012 + i * 0.37) % 1) + 1) % 1, q = 1 - f;
      const px = q * q * (x + 1) + 2 * q * f * (x + 131) + f * f * (x + 261);
      const py = q * q * (GY - 70) + 2 * q * f * (GY - 50) + f * f * (GY - 70);
      c.globalAlpha = 0.9; c.fillStyle = C.acc; c.beginPath(); c.arc(px, py, 2.4, 0, 7); c.fill(); c.globalAlpha = 0.3;
    }
    c.restore();
  }

  function ground() {
    const c = cx, C = g.C;
    const holes = obs.filter((o) => o.k === "hole").sort((a, b) => a.x - b.x);
    c.strokeStyle = C.ink; c.lineWidth = 2; c.beginPath();
    let x0 = 0;
    for (const h of holes) {
      if (h.x > x0) { c.moveTo(x0, GY); c.lineTo(h.x, GY); }
      x0 = Math.max(x0, h.x + h.w);
    }
    c.moveTo(x0, GY); c.lineTo(W, GY); c.stroke();
    c.save(); c.fillStyle = C.mut; c.globalAlpha = 0.45; c.font = "500 11px Inter, system-ui, sans-serif";
    for (let i = Math.floor(dist / 46); i * 46 - dist < W; i++) {
      const x = i * 46 - dist;
      if (holes.some((h) => x > h.x - 6 && x < h.x + h.w)) continue;
      c.fillText((i * 7919) % 13 > 6 ? "1" : "0", x, GY + 16 + (i % 3) * 4);
    }
    c.restore();
  }

  /* logic */
  function reset() {
    p = { x: 70, y: GY, vy: 0, duck: false, ground: true, falling: false };
    obs = []; fx = []; dist = 0; score = 0; sp = 6; gap = 520; lives = 1; t = 0;
    shieldT = 0; slowT = 0; zipT = 0; inv = 0;
    milestone = 0; flashT = 0; jumpBuf = 0;
  }

  function say(message) { flash = message; flashT = 130; }

  function spawn() {
    const s = dist / 100;
    if (Math.random() < 0.14 && !obs.some((o) => o.pu)) {
      const k = POWER_UPS[Math.floor(Math.random() * POWER_UPS.length)];
      obs.push({ k, x: W + 20, y: 112, w: PU, h: PU, pu: true });
      return;
    }
    const pool = ["wall", "bug", "wall", "bug"];
    if (s > 40) pool.push("hole");
    if (s > 90) pool.push("hook", "hook");
    if (s > 150) pool.push("spam", "spam");
    const k = pool[Math.floor(Math.random() * pool.length)];
    if (k === "wall") {
      const two = s > 60 && Math.random() < 0.35;
      obs.push({ k, x: W + 20, w: two ? 44 : 24, h: two ? 34 : Math.random() < 0.5 ? 34 : 46 });
    } else if (k === "hole") obs.push({ k, x: W + 20, w: 44 + Math.random() * 26 });
    else if (k === "spam") obs.push({ k, x: W + 20, y: 154, w: 32 });
    else obs.push({ k, x: W + 20, w: k === "bug" ? 30 : 28 });
  }

  function box(o) {
    if (o.k === "wall") return { x: o.x + 2, y: GY - o.h + 4, w: o.w - 4, h: o.h - 4 };
    if (o.k === "bug") return { x: o.x + 2, y: GY - 19, w: 26, h: 19 };
    if (o.k === "hook") return { x: o.x, y: -20, w: 24, h: 192 };
    if (o.k === "spam") return { x: o.x + 2, y: o.y, w: 28, h: 19 };
    return { x: o.x, y: o.y + Math.sin(t / 8) * 4, w: o.w, h: o.h };
  }

  function centre(o) {
    if (o.k === "hook") return [o.x + 12, 160];
    if (o.k === "spam") return [o.x + 16, o.y + 10];
    if (o.k === "hole") return [o.x + o.w / 2, GY];
    if (o.k === "wall") return [o.x + o.w / 2, GY - o.h / 2];
    return [o.x + 15, GY - 10];
  }

  function collect(o) {
    if (o.k === "shield") { shieldT = 300; say("VPN shield on: tunnelling through!"); }
    else if (o.k === "ticket") { lives = Math.min(3, lives + 1); say("Ticket resolved: +1 life"); }
    else if (o.k === "ntp") { slowT = 300; say("NTP sync: time slows down"); }
    else if (o.k === "zip") { zipT = 360; say("Compressed! Slip under hooks and spam"); }
    else if (o.k === "sweep") {
      let cleared = 0;
      for (const other of obs) {
        if (other.pu || other.x > W) continue;
        other.gone = true; cleared++;
        const [ox, oy] = centre(other);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          fx.push({ x: ox, y: oy, vx: Math.cos(a) * 2.5, vy: Math.sin(a) * 2.5 - 1, life: 40 });
        }
      }
      say(cleared ? `Antivirus scan: ${cleared} threat${cleared > 1 ? "s" : ""} removed` : "Antivirus scan: all clear");
    }
  }

  function over(cause) {
    st = "over";
    onOver({ cause, score: Math.floor(score * 10) / 10 });
  }

  function hitbox() {
    if (zipT > 0) return p.duck ? { x: p.x + 2, y: p.y - 13, w: 24, h: 13 } : { x: p.x + 8, y: p.y - 21, w: 17, h: 21 };
    return p.duck ? { x: p.x - 2, y: p.y - 21, w: 40, h: 21 } : { x: p.x + 3, y: p.y - 35, w: 28, h: 35 };
  }

  function update(dt) {
    t += dt;
    for (const f of fx) { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 0.08 * dt; f.life -= dt; }
    fx = fx.filter((f) => f.life > 0);
    if (p.falling) {
      p.vy += 0.62 * dt; p.y += p.vy * dt;
      if (p.y > GY + 60) over("hole");
      return;
    }
    sp = Math.min(13, 6 + dist / 4000);
    const move = sp * dt * (slowT > 0 ? 0.6 : 1);
    dist += move;
    score += move / 100;
    shieldT = Math.max(0, shieldT - dt); slowT = Math.max(0, slowT - dt);
    zipT = Math.max(0, zipT - dt);
    inv = Math.max(0, inv - dt); flashT = Math.max(0, flashT - dt); jumpBuf = Math.max(0, jumpBuf - dt);
    if (p.ground && jumpBuf > 0) { p.vy = -11.5; p.ground = false; jumpBuf = 0; }
    if (!p.ground && duckHeld) p.vy += 1.1 * dt;
    p.vy += 0.62 * dt; p.y += p.vy * dt;
    if (p.y >= GY) { p.y = GY; p.vy = 0; p.ground = true; }
    p.duck = p.ground && duckHeld;
    gap -= move;
    if (gap <= 0) { spawn(); gap = 260 + sp * 30 + Math.random() * 300; }
    for (const o of obs) o.x -= move * (o.k === "spam" ? 1.25 : 1);
    obs = obs.filter((o) => o.x + o.w > -60);
    const safe = shieldT > 0 || inv > 0;
    const hb = hitbox();
    for (const o of obs) {
      if (o.gone) continue;
      if (o.k === "hole") {
        if (p.ground && !safe && p.x + 8 > o.x && p.x + 26 < o.x + o.w) {
          if (lives > 1) { lives--; inv = 90; say("Ticket used: packet re-sent!"); }
          else { p.falling = true; p.ground = false; p.vy = 1; return; }
        }
        continue;
      }
      if (!hit(hb, box(o))) continue;
      if (o.pu) { o.gone = true; collect(o); }
      else if (!safe) {
        if (lives > 1) { lives--; inv = 90; say("Ticket used: back online!"); }
        else { over(o.k); return; }
      }
    }
    obs = obs.filter((o) => !o.gone);
    const m = Math.floor(score / 100);
    if (m > milestone) { milestone = m; say(MILESTONES[(m - 1) % MILESTONES.length]); }
  }

  function hud() {
    const c = cx, C = g.C;
    c.save(); c.font = "600 14px Inter, system-ui, sans-serif"; c.textBaseline = "top";
    c.fillStyle = C.mut; c.textAlign = "left";
    c.fillText(`${Math.round(sp * 70 * (slowT > 0 ? 0.6 : 1))} Mbps`, 14, 12);
    for (let i = 0; i < lives; i++) { rr(c, 14 + i * 16, 32, 11, 9, 2); c.fillStyle = C.acc; c.fill(); }
    const active = [["VPN", shieldT, 300], ["NTP", slowT, 300], ["ZIP", zipT, 360]].filter((a) => a[1] > 0);
    c.font = "700 10px Inter, system-ui, sans-serif"; c.textBaseline = "middle";
    active.forEach(([name, left, total], i) => {
      const y = 52 + i * 13;
      c.fillStyle = C.mut; c.fillText(name, 14, y);
      c.fillStyle = C.soft; c.fillRect(40, y - 2, 60, 4);
      c.fillStyle = C.acc; c.fillRect(40, y - 2, (60 * left) / total, 4);
    });
    c.textBaseline = "top"; c.font = "600 14px Inter, system-ui, sans-serif";
    c.textAlign = "right"; c.fillStyle = C.ink; c.fillText(`${score.toFixed(1)} MB`, W - 14, 12);
    c.fillStyle = C.mut; c.fillText(`HI ${best.toFixed(1)}`, W - 14 - c.measureText("0000.0 MB").width - 18, 12);
    if (flashT > 0 && st === "run") {
      c.globalAlpha = Math.min(1, flashT / 25); c.textAlign = "center"; c.font = "700 15px Inter, system-ui, sans-serif";
      c.fillStyle = C.ink; c.fillText(flash, W / 2, 40);
    }
    c.restore();
  }

  function draw() {
    const c = cx;
    g.t = t;
    c.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    c.clearRect(0, 0, W, LH);
    if (slowT > 0) { c.save(); c.globalAlpha = 0.06; c.fillStyle = g.C.acc; c.fillRect(0, 0, W, LH); c.restore(); }
    scenery();
    for (const o of obs) if (o.k === "hole") drawHole(g, o.x, o.w);
    ground();
    const bob = Math.sin(t / 8) * 4;
    for (const o of obs) {
      if (o.k === "wall") drawWall(g, o.x, o.w, o.h);
      else if (o.k === "bug") drawBug(g, o.x);
      else if (o.k === "hook") drawHook(g, o.x);
      else if (o.k === "spam") drawSpam(g, o.x, o.y);
      else if (o.pu) { c.save(); POWER_UP_SPRITES[o.k](g, o.x, o.y + bob); c.restore(); }
    }
    c.save(); c.fillStyle = g.C.acc;
    for (const f of fx) { c.globalAlpha = Math.max(0, f.life / 40); c.fillRect(f.x - 2, f.y - 2, 4, 4); }
    c.restore();
    const playerT = st === "run" ? t : 0;
    if (zipT > 0) {
      // Flicker in the last second so the player sees the compression ending.
      const ending = zipT < 60 && Math.floor(zipT / 6) % 2;
      const k = ending ? 0.8 : 0.6;
      c.save(); c.translate(p.x + 17, p.y); c.scale(k, k); c.translate(-(p.x + 17), -p.y);
      drawPlayer({ ...g, t: playerT }, p.x, p.y, p.duck, shieldT > 0, inv > 0);
      c.restore();
    } else drawPlayer({ ...g, t: playerT }, p.x, p.y, p.duck, shieldT > 0, inv > 0);
    hud();
  }

  function fit() {
    const r = stage.getBoundingClientRect();
    if (!r.height) return;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    scale = r.height / LH;
    W = r.width / scale;
  }

  function loop(ts) {
    const dt = last ? Math.min((ts - last) / 16.667, 3) : 1;
    last = ts;
    if (st === "run") update(dt);
    draw();
    raf = requestAnimationFrame(loop);
  }

  function readTheme() { g.C = themeColors(); }

  const themeObserver = new MutationObserver(readTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const resizeObserver = new ResizeObserver(fit);
  resizeObserver.observe(stage);
  reset();
  fit();
  raf = requestAnimationFrame(loop);

  return {
    get state() { return st; },
    start() { reset(); st = "run"; },
    jump() { if (st === "run") jumpBuf = 8; },
    setDuck(value) { duckHeld = Boolean(value); },
    setBest(value) { best = Number(value) || 0; },
    destroy() {
      cancelAnimationFrame(raf);
      themeObserver.disconnect();
      resizeObserver.disconnect();
    },
  };
}
