// Cloudflare Worker — 보리꼬리오리 설문 (IP별 임시저장 + 응답 수집 + 엑셀 내보내기)
// 바인딩: KV 네임스페이스 SURVEY / 환경변수 ALLOWED_ORIGIN, ADMIN_TOKEN, IP_SALT

const ROW_LEN = 15; // 제출 한 줄의 칸 수 (사이트의 응답 열과 동일)

async function ipKey(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const data = new TextEncoder().encode((env.IP_SALT || "") + ip);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(h).map(b => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    // 진행 상황(임시저장): IP 해시 키, 90일 보관
    if (url.pathname === "/api/draft") {
      const key = "draft:" + await ipKey(request, env);
      if (request.method === "GET") return json({ draft: JSON.parse((await env.SURVEY.get(key)) || "null") });
      if (request.method === "PUT") {
        const body = await request.text();
        if (body.length > 50000) return json({ error: "too large" }, 413);
        await env.SURVEY.put(key, body, { expirationTtl: 60 * 60 * 24 * 90 });
        return json({ ok: true });
      }
    }

    // 제출: 한 행씩 저장
    if (url.pathname === "/api/submit" && request.method === "POST") {
      const { row } = await request.json();
      if (!Array.isArray(row) || row.length !== ROW_LEN) return json({ error: "bad row" }, 400);
      const id = "sub:" + new Date().toISOString() + ":" + crypto.randomUUID().slice(0, 8);
      await env.SURVEY.put(id, JSON.stringify(row.map(String)));
      await env.SURVEY.delete("draft:" + await ipKey(request, env));
      return json({ ok: true });
    }

    // 관리자: 응답 목록(JSON) 내려받기  /export.json?token=ADMIN_TOKEN&cursor=...
    // 한 번에 최대 40건씩 돌려주고, 남은 게 있으면 cursor를 함께 줍니다. (관리 페이지 admin.html 이 이어서 받아 zip으로 묶음)
    if (url.pathname === "/export.json") {
      if (!env.ADMIN_TOKEN || url.searchParams.get("token") !== env.ADMIN_TOKEN) return json({ error: "forbidden" }, 403);
      const list = await env.SURVEY.list({ prefix: "sub:", limit: 40, cursor: url.searchParams.get("cursor") || undefined });
      const items = (await Promise.all(list.keys.map(async k => {
        const v = await env.SURVEY.get(k.name);
        return v ? { id: k.name, row: JSON.parse(v) } : null;
      }))).filter(Boolean);
      return json({ items, cursor: list.list_complete ? null : list.cursor });
    }

    // 관리자: 응답 삭제  POST /api/delete?token=ADMIN_TOKEN  본문 {"ids":["sub:...", ...]}  (되돌릴 수 없음)
    if (url.pathname === "/api/delete" && request.method === "POST") {
      if (!env.ADMIN_TOKEN || url.searchParams.get("token") !== env.ADMIN_TOKEN) return json({ error: "forbidden" }, 403);
      const { ids } = await request.json();
      if (!Array.isArray(ids) || ids.length > 40 || !ids.every(i => typeof i === "string" && i.startsWith("sub:"))) return json({ error: "bad ids" }, 400);
      await Promise.all(ids.map(i => env.SURVEY.delete(i)));
      return json({ ok: true, deleted: ids.length });
    }
    return new Response("not found", { status: 404, headers: cors });
  }
};
