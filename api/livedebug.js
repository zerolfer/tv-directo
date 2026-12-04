// Temporal: diagnóstico
module.exports = async (req, res) => {
  const r = await fetch("https://www.youtube.com/@LofiGirl/live", { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "accept-language": "es-ES,es;q=0.9", cookie: "SOCS=CAI; CONSENT=YES+1" } });
  const t = await r.text();
  const all = (s) => { const out = []; let i = -1; while ((i = t.indexOf(s, i + 1)) >= 0 && out.length < 4) out.push(t.slice(Math.max(0, i - 150), i + 40)); return out; };
  res.setHeader("cache-control", "no-store");
  res.json({ v: 4, live: all('"isLive":true').length, up: all('"isUpcoming":true'), pov: t.includes('"playerOverlayVideoDetailsRenderer"'), canon: (t.match(/<link rel="canonical" href="([^"]+)"/) || [])[1], og: (t.match(/<meta property="og:url" content="([^"]+)"/) || [])[1] });
};
