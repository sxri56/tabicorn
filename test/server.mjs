import http from "node:http"; import { readFileSync } from "node:fs";
const CSP = "default-src 'none'; style-src 'none'; img-src 'none'; script-src 'none'; require-trusted-types-for 'script'";
http.createServer((req, res) => {
  const name = (req.url.split("?")[0].slice(1) || "basic.html");
  try {
    const body = readFileSync(new URL("./fixtures/" + name, import.meta.url));
    const h = { "content-type": "text/html; charset=utf-8" };
    if (name === "csp.html") h["content-security-policy"] = CSP;
    res.writeHead(200, h); res.end(body);
  } catch { res.writeHead(404); res.end("nope"); }
}).listen(8765, "127.0.0.1", () => console.log("fixtures on :8765"));
