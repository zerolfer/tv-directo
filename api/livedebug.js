// Temporal: diagnóstico de lo que recibe Vercel
module.exports = async (req, res) => {
  const url = req.query.u === "tw" ? "https://www.twitch.tv/kaicenat" : "https://www.youtube.com/@LofiGirl/live";
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "accept-language": "es-ES,es;q=0.9", cookie: "SOCS=CAI; CONSENT=YES+1" } });
  const t = await r.text();
  res.setHeader("cache-control", "no-store");
  res.json({ status: r.status, final: r.url, len: t.length, canon: (t.match(/<link rel="canonical" href="([^"]+)"/) || [])[1], isLive: t.includes('"isLive":true'), lb: t.includes('isLiveBroadcast'), title: (t.match(/<title>([^<]*)/) || [])[1] });
};
