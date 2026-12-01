import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverPath = "/Users/slava/tools/patchright-mcp/packages/playwright-mcp/cli.js";
const transport = new StdioClientTransport({
  command: "node",
  args: [
    serverPath,
    "--browser", "chrome",
    "--user-data-dir", "/Users/slava/.cache/patchright-mcp-test-profile",
    "--init-script", "/Users/slava/tools/patchright-mcp/scripts/stealth-fingerprint.js",
  ],
  stderr: "inherit",
  env: { ...process.env, CF_DEBUG: "1" },
});
const client = new Client({ name: "cf-test", version: "1.0.0" });
await client.connect(transport);

const t0 = Date.now();
const res = await client.callTool({ name: "browser_navigate", arguments: { url: process.argv[2] || "https://nopecha.com/demo/cloudflare" } });
console.log("NAV ms:", Date.now() - t0);

const ev = await client.callTool({
  name: "browser_evaluate",
  arguments: { function: "() => ({ title: document.title, url: location.href, webdriver: navigator.webdriver })" },
});
console.log("EVAL:", (ev.content || []).map((c) => c.text || "").join("\n").slice(0, 400));

const t1 = Date.now();
const solve = await client.callTool({ name: "browser_cloudflare_solve", arguments: {} });
console.log("SOLVE ms:", Date.now() - t1);
console.log("SOLVE:", (solve.content || []).map((c) => c.text || "").join("\n").slice(0, 800));

await client.close();
