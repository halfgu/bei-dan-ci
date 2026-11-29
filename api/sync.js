// Vercel Serverless Function: learning-data cloud sync backed by Vercel KV (Upstash Redis REST).
// Client contract:
//   Header: x-sync-code: <user-chosen code, >=6 chars>
//   GET  /api/sync  -> 200 {updatedAt, data} | 404 {error:"empty"}
//   POST /api/sync  body {updatedAt, data} -> 200 {ok:true, updatedAt}
// Data is keyed by sha256(sync code); the raw code is never stored.
export default async function handler(req, res) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) { res.status(501).json({ error: "kv_not_configured" }); return; }
  const code = req.headers["x-sync-code"] || "";
  if (typeof code !== "string" || code.length < 6 || code.length > 128) {
    res.status(400).json({ error: "bad_code" }); return;
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("vocab-sync:" + code));
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  const key = "vocab:" + hex;
  const kv = async (cmd) => {
    const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
    if (!r.ok) throw new Error("kv_" + r.status);
    return r.json();
  };
  try {
    if (req.method === "GET") {
      const out = await kv(["GET", key]);
      if (!out.result) { res.status(404).json({ error: "empty" }); return; }
      res.status(200).json(JSON.parse(out.result));
    } else if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      if (!body.data || typeof body.data !== "object") { res.status(400).json({ error: "bad_body" }); return; }
      const payload = JSON.stringify({ updatedAt: body.updatedAt || Date.now(), data: body.data });
      if (payload.length > 900000) { res.status(413).json({ error: "too_large" }); return; }
      await kv(["SET", key, payload]);
      res.status(200).json({ ok: true, updatedAt: body.updatedAt || Date.now() });
    } else {
      res.status(405).json({ error: "method" });
    }
  } catch (e) {
    res.status(502).json({ error: "kv_error" });
  }
}
