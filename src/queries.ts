// Shared read-only queries over the sample data, used by the MCP tools and the dashboard.
import { AS_OF, inventory, jobs, purchaseOrders, type Job } from "./data.js";

const isOpenPo = (status: string) => status !== "Received" && status !== "Closed";

export const openPoQty = (partNumber: string) =>
  purchaseOrders
    .filter((po) => isOpenPo(po.status))
    .flatMap((po) => po.lines)
    .filter((l) => l.partNumber === partNumber)
    .reduce((sum, l) => sum + (l.qtyOrdered - l.qtyReceived), 0);

export const jobProgress = (job: Job) => {
  const est = job.operations.reduce((s, o) => s + o.estHours, 0);
  const act = job.operations.reduce((s, o) => s + o.actualHours, 0);
  const earned = job.operations.reduce(
    (s, o) => s + (o.complete ? o.estHours : Math.min(o.actualHours, o.estHours * 0.9)),
    0,
  );
  return { estimatedHours: est, actualHours: act, percentComplete: est ? Math.round((earned / est) * 100) : 0 };
};

export const jobSummary = (job: Job) => ({
  jobId: job.jobId,
  customer: job.customer,
  project: job.project,
  status: job.status,
  tonnage: job.tonnage,
  contractValue: job.contractValue,
  dueDate: job.dueDate,
  projectManager: job.projectManager,
  ...jobProgress(job),
});

export const inventoryRows = () =>
  inventory.map((i) => {
    const avail = i.onHand - i.allocated;
    return {
      ...i,
      available: avail,
      onOrder: openPoQty(i.partNumber),
      belowReorder: avail <= i.reorderPoint,
      inventoryValue: Math.round(i.onHand * i.unitCost),
    };
  });

export const poSummary = (po: (typeof purchaseOrders)[number]) => ({
  poNumber: po.poNumber,
  vendor: po.vendor,
  orderDate: po.orderDate,
  promiseDate: po.promiseDate,
  status: po.status,
  buyer: po.buyer,
  lineCount: po.lines.length,
  totalValue: po.lines.reduce((s, l) => s + l.qtyOrdered * l.unitCost, 0),
  openValue: po.lines.reduce((s, l) => s + (l.qtyOrdered - l.qtyReceived) * l.unitCost, 0),
});

export function materialShortages() {
  const active = jobs.filter((j) => ["Released", "In Progress", "On Hold"].includes(j.status));
  const need = new Map<string, { remaining: number; jobs: string[] }>();
  for (const j of active)
    for (const m of j.materials) {
      const rem = m.qtyRequired - m.qtyIssued;
      if (rem <= 0) continue;
      const e = need.get(m.partNumber) ?? { remaining: 0, jobs: [] };
      e.remaining += rem;
      e.jobs.push(`${j.jobId} (${rem})`);
      need.set(m.partNumber, e);
    }
  const rows = [...need.entries()].map(([partNumber, e]) => {
    const item = inventory.find((i) => i.partNumber === partNumber)!;
    // Allocated stock is already reserved for these jobs, so on-hand is what can be issued.
    const shortBeforePOs = Math.max(0, e.remaining - item.onHand);
    const onOrder = openPoQty(partNumber);
    const latePOs = purchaseOrders
      .filter((po) => po.status === "Late" && po.lines.some((l) => l.partNumber === partNumber))
      .map((po) => po.poNumber);
    return {
      partNumber,
      description: item.description,
      remainingToIssue: e.remaining,
      onHand: item.onHand,
      available: item.onHand - item.allocated,
      onOrder,
      shortBeforePOs,
      shortAfterPOs: Math.max(0, shortBeforePOs - onOrder),
      latePOs,
      neededBy: e.jobs,
    };
  });
  return {
    asOf: AS_OF,
    shortages: rows.filter((r) => r.shortBeforePOs > 0),
    covered: rows.filter((r) => r.shortBeforePOs === 0).map((r) => r.partNumber),
  };
}

export function shopLoad() {
  const load = new Map<string, { remainingHours: number; jobs: Record<string, number> }>();
  for (const j of jobs.filter((x) => x.status === "Released" || x.status === "In Progress"))
    for (const o of j.operations) {
      if (o.complete) continue;
      const rem = Math.max(0, o.estHours - o.actualHours);
      const e = load.get(o.workCenter) ?? { remainingHours: 0, jobs: {} };
      e.remainingHours += rem;
      e.jobs[j.jobId] = (e.jobs[j.jobId] ?? 0) + rem;
      load.set(o.workCenter, e);
    }
  return [...load.entries()]
    .map(([workCenter, e]) => ({ workCenter, ...e }))
    .sort((a, b) => b.remainingHours - a.remainingHours);
}
