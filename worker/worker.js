// Cloudflare Worker — 보리꼬리오리 설문 (IP별 임시저장 + 응답 수집 + 엑셀 내보내기)
// 바인딩: KV 네임스페이스 SURVEY / 환경변수 ALLOWED_ORIGIN, ADMIN_TOKEN, IP_SALT

/* minimal XLSX writer: rows = array of arrays of strings. Returns Uint8Array */
function makeXlsx(rows, widths) {
  var enc = new TextEncoder();
  var esc = function (s) {
    return String(s == null ? "" : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  };
  var col = function (i) {
    var s = ""; i++;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  };
  var sheetRows = rows.map(function (r, ri) {
    var cells = r.map(function (v, ci) {
      var style = ri === 0 ? 1 : 2;
      return '<c r="' + col(ci) + (ri + 1) + '" t="inlineStr" s="' + style + '"><is><t xml:space="preserve">' + esc(v) + "</t></is></c>";
    }).join("");
    return '<row r="' + (ri + 1) + '">' + cells + "</row>";
  }).join("");
  var cols = (widths || []).map(function (w, i) {
    return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
  }).join("");
  var X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var files = [
    ["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="응답" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", X + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Malgun Gothic"/></font><font><b/><sz val="11"/><name val="Malgun Gothic"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ["xl/worksheets/sheet1.xml", X + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + cols + "</cols><sheetData>" + sheetRows + "</sheetData></worksheet>"]
  ];
  var table = [];
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  var crc32 = function (b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  var chunks = [], central = [], offset = 0;
  var u16 = function (v) { return [v & 255, (v >>> 8) & 255]; };
  var u32 = function (v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; };
  files.forEach(function (f) {
    var name = enc.encode(f[0]), data = enc.encode(f[1]), crc = crc32(data);
    var lh = [0x50, 0x4b, 3, 4].concat(u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
    chunks.push(new Uint8Array(lh), name, data);
    var ch = [0x50, 0x4b, 1, 2].concat(u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset));
    central.push(new Uint8Array(ch), name);
    offset += lh.length + name.length + data.length;
  });
  var cdSize = 0; central.forEach(function (c) { cdSize += c.length; });
  var end = new Uint8Array([0x50, 0x4b, 5, 6].concat(u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(offset), u16(0)));
  var all = chunks.concat(central, [end]), total = 0;
  all.forEach(function (a) { total += a.length; });
  var out = new Uint8Array(total), p = 0;
  all.forEach(function (a) { out.set(a, p); p += a.length; });
  return out;
}
var XLSX_HEADERS = ["제출일시", "이름", "닉네임", "전화번호", "올해를 한 단어로 표현하면?", "올해 가장 뿌듯했던 순간은?", "올해 가장 아쉬웠던 점은?", "신년 계획에서 지킨 것과 못 지킨 것은?", "올해 가장 많이 들은 곡은?", "한 해를 마무리하는 기분은?", "내년에 꼭 해보고 싶은 것은?", "내년에 놓아주고 싶은 것은?", "새해가 되면 달라질 것 같나요, 그대로일 것 같나요?", "책 게재 동의", "개인정보 동의"];
var XLSX_WIDTHS = [20, 12, 12, 16, 22, 36, 36, 40, 24, 28, 32, 32, 40, 12, 12];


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
      if (!Array.isArray(row) || row.length !== XLSX_HEADERS.length) return json({ error: "bad row" }, 400);
      const id = "sub:" + new Date().toISOString() + ":" + crypto.randomUUID().slice(0, 8);
      await env.SURVEY.put(id, JSON.stringify(row.map(String)));
      await env.SURVEY.delete("draft:" + await ipKey(request, env));
      return json({ ok: true });
    }

    // 관리자: 전체 응답 엑셀 내보내기  /export.xlsx?token=ADMIN_TOKEN
    if (url.pathname === "/export.xlsx") {
      if (!env.ADMIN_TOKEN || url.searchParams.get("token") !== env.ADMIN_TOKEN) return new Response("forbidden", { status: 403 });
      const rows = [XLSX_HEADERS];
      let cursor;
      do {
        const list = await env.SURVEY.list({ prefix: "sub:", cursor });
        for (const k of list.keys) rows.push(JSON.parse(await env.SURVEY.get(k.name)));
        cursor = list.list_complete ? undefined : list.cursor;
      } while (cursor);
      return new Response(makeXlsx(rows, XLSX_WIDTHS), {
        headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="responses.xlsx"' }
      });
    }
    return new Response("not found", { status: 404, headers: cors });
  }
};
