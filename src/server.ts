import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AS_OF, COMPANY, inventory, jobs, purchaseOrders } from "./data.js";
import { inventoryRows, jobProgress, jobSummary, materialShortages, poSummary, shopLoad } from "./queries.js";

const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

const notFound = (what: string) => ({
  content: [{ type: "text" as const, text: `${what} not found.` }],
  isError: true,
});

const contains = (haystack: string, needle?: string) =>
  !needle || haystack.toLowerCase().includes(needle.toLowerCase());

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "steelfab-erp-demo", version: "1.0.0" },
    {
      instructions:
        `Read-only demo ERP for ${COMPANY}, a structural steel fabricator. ` +
        `All records are fictional sample data as of ${AS_OF}. ` +
        "Use these tools to answer questions about jobs, shop load, inventory, purchase orders and material shortages.",
    },
  );

  server.registerTool(
    "list_jobs",
    {
      title: "List jobs",
      description: "List fabrication jobs with status, tonnage, due date and percent complete. Optionally filter by status, customer or project manager.",
      inputSchema: {
        status: z.enum(["Quoted", "Released", "In Progress", "On Hold", "Shipped", "Closed"]).optional(),
        customer: z.string().optional().describe("Part of the customer name"),
        projectManager: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ status, customer, projectManager }) =>
      json(
        jobs
          .filter((j) => !status || j.status === status)
          .filter((j) => contains(j.customer, customer))
          .filter((j) => contains(j.projectManager, projectManager))
          .map(jobSummary),
      ),
  );

  server.registerTool(
    "get_job",
    {
      title: "Get job details",
      description: "Full detail for one job: routing operations by work center with estimated vs actual hours, material requirements, and purchase order lines tied to the job.",
      inputSchema: { jobId: z.string().describe("Job number, e.g. J-24117") },
      annotations: { readOnlyHint: true },
    },
    async ({ jobId }) => {
      const job = jobs.find((j) => j.jobId.toLowerCase() === jobId.trim().toLowerCase());
      if (!job) return notFound(`Job ${jobId}`);
      const poLines = purchaseOrders.flatMap((po) =>
        po.lines
          .filter((l) => l.jobId === job.jobId)
          .map((l) => ({ poNumber: po.poNumber, vendor: po.vendor, poStatus: po.status, promiseDate: po.promiseDate, ...l })),
      );
      return json({ ...job, ...jobProgress(job), purchaseOrderLines: poLines });
    },
  );

  server.registerTool(
    "check_inventory",
    {
      title: "Check inventory",
      description: "Look up stock: on hand, allocated to jobs, available, open PO quantity, reorder point and location. Filter by search text, shape or grade, or only items at or below reorder point.",
      inputSchema: {
        search: z.string().optional().describe("Text in part number or description, e.g. W16 or plate"),
        shape: z.enum(["W-Beam", "HSS", "Angle", "Channel", "Plate", "Pipe", "Consumable"]).optional(),
        grade: z.string().optional(),
        belowReorderOnly: z.boolean().optional().describe("Only items whose available qty is at or below reorder point"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ search, shape, grade, belowReorderOnly }) =>
      json(
        inventoryRows()
          .filter((i) => contains(`${i.partNumber} ${i.description}`, search))
          .filter((i) => !shape || i.shape === shape)
          .filter((i) => contains(i.grade, grade))
          .filter((i) => !belowReorderOnly || i.belowReorder),
      ),
  );

  server.registerTool(
    "list_purchase_orders",
    {
      title: "List purchase orders",
      description: "List purchase orders with vendor, promise date, status and open value. Filter by status, vendor, or job.",
      inputSchema: {
        status: z.enum(["Open", "Partially Received", "Received", "Closed", "Late"]).optional(),
        vendor: z.string().optional(),
        jobId: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ status, vendor, jobId }) =>
      json(
        purchaseOrders
          .filter((po) => !status || po.status === status)
          .filter((po) => contains(po.vendor, vendor))
          .filter((po) => !jobId || po.lines.some((l) => l.jobId?.toLowerCase() === jobId.toLowerCase()))
          .map(poSummary),
      ),
  );

  server.registerTool(
    "get_purchase_order",
    {
      title: "Get purchase order",
      description: "Full detail for one purchase order including every line, quantity received and the job each line is for.",
      inputSchema: { poNumber: z.string().describe("PO number, e.g. PO-88412") },
      annotations: { readOnlyHint: true },
    },
    async ({ poNumber }) => {
      const po = purchaseOrders.find((p) => p.poNumber.toLowerCase() === poNumber.trim().toLowerCase());
      return po ? json(po) : notFound(`Purchase order ${poNumber}`);
    },
  );

  server.registerTool(
    "material_shortages",
    {
      title: "Material shortage report",
      description: "Compare what active jobs still need to issue against available stock and open PO quantity. Flags parts that are short, and whether incoming POs cover the gap or are late.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => json(materialShortages()),
  );

  server.registerTool(
    "shop_load",
    {
      title: "Shop load by work center",
      description: "Remaining estimated hours by work center (saw, beamline, plasma, fit-up, weld, paint, ship) across released and in-progress jobs, with the jobs driving each.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => json(shopLoad()),
  );

  return server;
}
