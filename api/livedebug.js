// Temporal: diagnóstico de lo que recibe Vercel
module.exports = async (req, res) => {
  const url = req.query.u === "tw" ? "https://www.twitch.tv/knekro" : req.query.u === "abc" ? "https://www.youtube.com/@abc/live" : "https://www.youtube.com/@LofiGirl/live";
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "accept-language": "es-ES,es;q=0.9", cookie: "SOCS=CAI; CONSENT=YES+1" } });
  const t = await r.text();
  const around = (s, n = 200) => { const i = t.indexOf(s); return i < 0 ? null : t.slice(i, i + n); };
  res.setHeader("cache-control", "no-store");
  res.json({ v: 3, status: r.status, len: t.length, vd: around('"videoDetails":{', 120), ps: around('"playabilityStatus":{', 160), live: around('"isLive":true', 40), lb: around("isLiveBroadcast", 40), head: t.slice(0, 300) });
};
