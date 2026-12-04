// Temporal: diagnóstico de lo que recibe Vercel
module.exports = async (req, res) => {
  const url = req.query.u === "tw" ? "https://www.twitch.tv/kaicenat" : req.query.u === "abc" ? "https://www.youtube.com/@abc/live" : "https://www.youtube.com/@LofiGirl/live";
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "accept-language": "es-ES,es;q=0.9", cookie: "SOCS=CAI; CONSENT=YES+1" } });
  const t = await r.text();
  const around = (s) => { const i = t.indexOf(s); return i < 0 ? null : t.slice(Math.max(0, i - 80), i + 160); };
  res.setHeader("cache-control", "no-store");
  res.json({ status: r.status, len: t.length, canonical: around("canonical"), ogurl: around("og:url"), ls: t.includes('"liveStreamability"'), upcoming: t.includes('"isUpcoming":true'), lb: around("isLiveBroadcast") });
};
