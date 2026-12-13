const UUID = Deno.env.get("UUID") || "9453b420-18e9-4a9f-9c0c-0a1bed61b1ff";
const WSPATH = "/" + UUID.slice(0, 8);
const SUB_PATH = "/sub";
const uuidBytes = UUID.replace(/-/g, "").match(/../g).map(h => parseInt(h, 16));
function parseVless(buf) {
  if (buf.length < 18) return null;
  const version = buf[0];
  for (let i = 0; i < 16; i++) if (buf[1 + i] !== uuidBytes[i]) return null;
  let off = 17;
  const optLen = buf[off]; off += 1 + optLen;
  const cmd = buf[off]; off += 1;
  if (cmd !== 1) return null;
  const port = (buf[off] << 8) | buf[off + 1]; off += 2;
  const atyp = buf[off]; off += 1;
  let host;
  if (atyp === 1) { host = `${buf[off]}.${buf[off+1]}.${buf[off+2]}.${buf[off+3]}`; off += 4; }
  else if (atyp === 2) { const len = buf[off]; off += 1; host = new TextDecoder().decode(buf.slice(off, off + len)); off += len; }
  else if (atyp === 3) { const p = []; for (let i = 0; i < 8; i++) { p.push(((buf[off] << 8) | buf[off+1]).toString(16)); off += 2; } host = p.join(":"); }
  else return null;
  return { version, port, host, rest: buf.slice(off) };
}
Deno.serve({ port: 8000 }, async (req) => {
  const url = new URL(req.url);
  const host = url.host;
  if (url.pathname === "/healthz") return new Response("ok");
  if (url.pathname === SUB_PATH) {
    const link = `vless://${UUID}@${host}:443?encryption=none&security=tls&sni=${host}&fp=chrome&type=ws&host=${host}&path=%2F${UUID.slice(0,8)}#MyNode-Tokyo`;
    return new Response(btoa(link), { headers: { "content-type": "text/plain" } });
  }
  if (url.pathname === WSPATH && req.headers.get("upgrade") === "websocket") {
    const { socket, response } = Deno.upgradeWebSocket(req);
    let conn = null;
    socket.addEventListener("message", async (e) => {
      try {
        const data = new Uint8Array(e.data instanceof ArrayBuffer ? e.data : await e.data.arrayBuffer());
        if (!conn) {
          const parsed = parseVless(data);
          if (!parsed) { socket.close(); return; }
          socket.send(new Uint8Array([parsed.version, 0]));
          conn = await Deno.connect({ hostname: parsed.host, port: parsed.port });
          if (parsed.rest.length) await conn.write(parsed.rest);
          (async () => {
            const reader = conn.readable.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (socket.readyState === WebSocket.OPEN) socket.send(value);
            }
            try { socket.close(); } catch (_) {}
          })();
        } else {
          await conn.write(data);
        }
      } catch (_) { try { socket.close(); } catch (_) {} }
    });
    socket.addEventListener("close", () => { try { conn?.close(); } catch (_) {} });
    return response;
  }
  return new Response("<html><head><title>Welcome</title></head><body><h1>Welcome to nginx!</h1></body></html>", { headers: { "content-type": "text/html" } });
});
