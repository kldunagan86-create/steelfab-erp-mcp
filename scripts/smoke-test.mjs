import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const c = new Client({ name: "t", version: "1" });
await c.connect(new StreamableHTTPClientTransport(new URL(process.argv[2])));
const { tools } = await c.listTools();
console.log(tools.map(t => t.name).join(", "));
for (const [n, a] of [["material_shortages", {}], ["shop_load", {}], ["check_inventory", { belowReorderOnly: true }], ["get_job", { jobId: "j-24117" }], ["list_jobs", { status: "In Progress" }], ["get_purchase_order", { poNumber: "PO-1" }]]) {
  const r = await c.callTool({ name: n, arguments: a });
  console.log("==", n, r.isError ? "ERROR" : "", r.content[0].text.slice(0, 700));
}
await c.close();
