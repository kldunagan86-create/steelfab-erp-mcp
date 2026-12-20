// All data in this file is fictional sample data for demonstration purposes.
// "Ridgeline Demo Fabrication" is a made-up company; customers, vendors and
// people are invented and do not refer to real organizations.

export type JobStatus = "Quoted" | "Released" | "In Progress" | "On Hold" | "Shipped" | "Closed";

export interface Operation {
  seq: number;
  workCenter: "SAW" | "CNC-BEAMLINE" | "PLASMA" | "FIT-UP" | "WELD" | "PAINT" | "SHIP";
  description: string;
  estHours: number;
  actualHours: number;
  complete: boolean;
}

export interface MaterialReq {
  partNumber: string;
  qtyRequired: number;
  qtyIssued: number;
}

export interface Job {
  jobId: string;
  customer: string;
  project: string;
  description: string;
  status: JobStatus;
  tonnage: number;
  pieceCount: number;
  contractValue: number;
  releasedDate: string | null;
  dueDate: string;
  projectManager: string;
  operations: Operation[];
  materials: MaterialReq[];
}

export interface InventoryItem {
  partNumber: string;
  description: string;
  shape: "W-Beam" | "HSS" | "Angle" | "Channel" | "Plate" | "Pipe" | "Consumable";
  grade: string;
  uom: "EA" | "LB" | "FT" | "BOX";
  onHand: number;
  allocated: number;
  reorderPoint: number;
  unitCost: number;
  location: string;
}

export interface POLine {
  line: number;
  partNumber: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCost: number;
  jobId: string | null;
}

export interface PurchaseOrder {
  poNumber: string;
  vendor: string;
  orderDate: string;
  promiseDate: string;
  status: "Open" | "Partially Received" | "Received" | "Closed" | "Late";
  buyer: string;
  lines: POLine[];
}

export const COMPANY = "Ridgeline Demo Fabrication (fictional)";
export const AS_OF = "2026-12-18";

export const inventory: InventoryItem[] = [
  { partNumber: "W12X26-40", description: "W12x26 wide flange beam, 40 ft", shape: "W-Beam", grade: "A992", uom: "EA", onHand: 34, allocated: 28, reorderPoint: 12, unitCost: 1352.0, location: "Yard A-3" },
  { partNumber: "W16X31-40", description: "W16x31 wide flange beam, 40 ft", shape: "W-Beam", grade: "A992", uom: "EA", onHand: 8, allocated: 10, reorderPoint: 10, unitCost: 1612.0, location: "Yard A-4" },
  { partNumber: "W24X55-50", description: "W24x55 wide flange beam, 50 ft", shape: "W-Beam", grade: "A992", uom: "EA", onHand: 6, allocated: 6, reorderPoint: 4, unitCost: 3575.0, location: "Yard A-6" },
  { partNumber: "W8X31-30", description: "W8x31 wide flange column, 30 ft", shape: "W-Beam", grade: "A992", uom: "EA", onHand: 40, allocated: 16, reorderPoint: 10, unitCost: 1209.0, location: "Yard A-1" },
  { partNumber: "HSS6X6X1/4-40", description: "HSS 6x6x1/4 square tube, 40 ft", shape: "HSS", grade: "A500 Gr C", uom: "EA", onHand: 25, allocated: 30, reorderPoint: 10, unitCost: 980.0, location: "Yard B-2" },
  { partNumber: "HSS4X4X3/16-24", description: "HSS 4x4x3/16 square tube, 24 ft", shape: "HSS", grade: "A500 Gr C", uom: "EA", onHand: 60, allocated: 18, reorderPoint: 20, unitCost: 265.0, location: "Yard B-1" },
  { partNumber: "L4X4X3/8-20", description: "Angle 4x4x3/8, 20 ft", shape: "Angle", grade: "A36", uom: "EA", onHand: 85, allocated: 40, reorderPoint: 30, unitCost: 196.0, location: "Rack C-2" },
  { partNumber: "C10X15.3-20", description: "Channel C10x15.3, 20 ft", shape: "Channel", grade: "A36", uom: "EA", onHand: 9, allocated: 4, reorderPoint: 12, unitCost: 290.0, location: "Rack C-4" },
  { partNumber: "PL1/2-96X240", description: "Plate 1/2 in x 96 in x 240 in", shape: "Plate", grade: "A572 Gr 50", uom: "EA", onHand: 14, allocated: 9, reorderPoint: 6, unitCost: 2780.0, location: "Plate Bay 1" },
  { partNumber: "PL3/4-96X240", description: "Plate 3/4 in x 96 in x 240 in", shape: "Plate", grade: "A572 Gr 50", uom: "EA", onHand: 3, allocated: 5, reorderPoint: 4, unitCost: 4150.0, location: "Plate Bay 1" },
  { partNumber: "PIPE6-SCH40-21", description: "6 in Sch 40 pipe, 21 ft", shape: "Pipe", grade: "A53 Gr B", uom: "EA", onHand: 22, allocated: 8, reorderPoint: 8, unitCost: 410.0, location: "Rack D-1" },
  { partNumber: "WIRE-E71T-1-045", description: "Flux-core wire E71T-1 .045, 33 lb spool", shape: "Consumable", grade: "AWS E71T-1", uom: "EA", onHand: 48, allocated: 0, reorderPoint: 30, unitCost: 118.0, location: "Weld Crib" },
  { partNumber: "BOLT-A325-3/4X2", description: "A325 heavy hex bolt 3/4 x 2 in, box of 50", shape: "Consumable", grade: "A325", uom: "BOX", onHand: 12, allocated: 15, reorderPoint: 10, unitCost: 96.0, location: "Hardware Crib" },
  { partNumber: "PRIMER-GRAY-5G", description: "Shop primer gray, 5 gal", shape: "Consumable", grade: "SSPC Paint 15", uom: "EA", onHand: 7, allocated: 0, reorderPoint: 10, unitCost: 210.0, location: "Paint Room" },
];

const ops = (rows: [Operation["workCenter"], string, number, number, boolean][]): Operation[] =>
  rows.map(([workCenter, description, estHours, actualHours, complete], i) => ({
    seq: (i + 1) * 10, workCenter, description, estHours, actualHours, complete,
  }));

export const jobs: Job[] = [
  {
    jobId: "J-24117", customer: "Harbor Point Builders (fictional)", project: "Lakeside Medical Office Bldg",
    description: "Structural steel package: columns, beams, moment frames, levels 1-3",
    status: "In Progress", tonnage: 182.5, pieceCount: 642, contractValue: 798000,
    releasedDate: "2026-10-28", dueDate: "2027-01-22", projectManager: "Dana Whitfield",
    operations: ops([
      ["SAW", "Cut columns and beams to length", 96, 101, true],
      ["CNC-BEAMLINE", "Drill and cope beams", 140, 118, false],
      ["PLASMA", "Cut gussets, base plates, shear tabs", 64, 60, true],
      ["FIT-UP", "Fit connections", 210, 132, false],
      ["WELD", "Weld moment connections", 260, 121, false],
      ["PAINT", "Shop prime", 80, 0, false],
      ["SHIP", "Load and ship by sequence", 30, 0, false],
    ]),
    materials: [
      { partNumber: "W12X26-40", qtyRequired: 20, qtyIssued: 20 },
      { partNumber: "W16X31-40", qtyRequired: 22, qtyIssued: 12 },
      { partNumber: "W8X31-30", qtyRequired: 16, qtyIssued: 16 },
      { partNumber: "PL1/2-96X240", qtyRequired: 6, qtyIssued: 6 },
      { partNumber: "BOLT-A325-3/4X2", qtyRequired: 15, qtyIssued: 0 },
    ],
  },
  {
    jobId: "J-24121", customer: "Granite Ridge Schools (fictional)", project: "Northview Elementary Gym Addition",
    description: "Long-span roof beams, HSS columns, misc. steel",
    status: "Released", tonnage: 96.0, pieceCount: 288, contractValue: 431000,
    releasedDate: "2026-12-08", dueDate: "2027-02-26", projectManager: "Marcus Lee",
    operations: ops([
      ["SAW", "Cut HSS columns and beams", 48, 6, false],
      ["CNC-BEAMLINE", "Drill roof beams", 70, 0, false],
      ["PLASMA", "Cut cap and base plates", 30, 0, false],
      ["FIT-UP", "Fit cap plates and clips", 110, 0, false],
      ["WELD", "Weld columns and clips", 130, 0, false],
      ["PAINT", "Shop prime", 40, 0, false],
      ["SHIP", "Ship", 16, 0, false],
    ]),
    materials: [
      { partNumber: "W24X55-50", qtyRequired: 6, qtyIssued: 0 },
      { partNumber: "HSS6X6X1/4-40", qtyRequired: 30, qtyIssued: 0 },
      { partNumber: "PL3/4-96X240", qtyRequired: 5, qtyIssued: 0 },
      { partNumber: "C10X15.3-20", qtyRequired: 4, qtyIssued: 0 },
    ],
  },
  {
    jobId: "J-24109", customer: "Bluewater Logistics (fictional)", project: "Distribution Center Mezzanine",
    description: "Pick-module mezzanine with stairs and handrail",
    status: "Shipped", tonnage: 41.2, pieceCount: 310, contractValue: 186500,
    releasedDate: "2026-09-15", dueDate: "2026-11-20", projectManager: "Dana Whitfield",
    operations: ops([
      ["SAW", "Cut members", 30, 28, true],
      ["CNC-BEAMLINE", "Drill beams", 26, 24, true],
      ["PLASMA", "Cut stair stringers and plates", 22, 25, true],
      ["FIT-UP", "Fit stairs and rail", 70, 81, true],
      ["WELD", "Weld stairs and rail", 85, 92, true],
      ["PAINT", "Shop prime", 24, 22, true],
      ["SHIP", "Ship", 8, 9, true],
    ]),
    materials: [
      { partNumber: "W12X26-40", qtyRequired: 8, qtyIssued: 8 },
      { partNumber: "L4X4X3/8-20", qtyRequired: 26, qtyIssued: 26 },
      { partNumber: "PIPE6-SCH40-21", qtyRequired: 8, qtyIssued: 8 },
    ],
  },
  {
    jobId: "J-24125", customer: "Summit Energy Partners (fictional)", project: "Substation Equipment Supports",
    description: "Galvanized equipment stands and pipe supports",
    status: "On Hold", tonnage: 28.7, pieceCount: 156, contractValue: 142000,
    releasedDate: "2026-11-30", dueDate: "2027-01-15", projectManager: "Marcus Lee",
    operations: ops([
      ["SAW", "Cut angles and pipe", 18, 4, false],
      ["PLASMA", "Cut base plates", 14, 0, false],
      ["FIT-UP", "Fit stands", 40, 0, false],
      ["WELD", "Weld stands", 52, 0, false],
      ["SHIP", "Ship to galvanizer", 6, 0, false],
    ]),
    materials: [
      { partNumber: "L4X4X3/8-20", qtyRequired: 14, qtyIssued: 2 },
      { partNumber: "HSS4X4X3/16-24", qtyRequired: 18, qtyIssued: 0 },
      { partNumber: "PL1/2-96X240", qtyRequired: 3, qtyIssued: 0 },
    ],
  },
  {
    jobId: "J-24130", customer: "Oakmont Development (fictional)", project: "Riverside Parking Deck Stair Towers",
    description: "Two stair towers with guardrail, bid stage",
    status: "Quoted", tonnage: 54.0, pieceCount: 420, contractValue: 268000,
    releasedDate: null, dueDate: "2027-04-09", projectManager: "Priya Raman",
    operations: [],
    materials: [],
  },
];

export const purchaseOrders: PurchaseOrder[] = [
  {
    poNumber: "PO-88412", vendor: "Tri-County Steel Service (fictional)", orderDate: "2026-11-18", promiseDate: "2026-12-12",
    status: "Late", buyer: "Rachel Ortiz",
    lines: [
      { line: 1, partNumber: "W16X31-40", qtyOrdered: 12, qtyReceived: 0, unitCost: 1598.0, jobId: "J-24117" },
      { line: 2, partNumber: "HSS6X6X1/4-40", qtyOrdered: 10, qtyReceived: 0, unitCost: 975.0, jobId: "J-24121" },
    ],
  },
  {
    poNumber: "PO-88420", vendor: "Atlantic Plate & Beam (fictional)", orderDate: "2026-12-02", promiseDate: "2026-12-30",
    status: "Open", buyer: "Rachel Ortiz",
    lines: [
      { line: 1, partNumber: "PL3/4-96X240", qtyOrdered: 4, qtyReceived: 0, unitCost: 4120.0, jobId: "J-24121" },
      { line: 2, partNumber: "W24X55-50", qtyOrdered: 4, qtyReceived: 0, unitCost: 3540.0, jobId: null },
    ],
  },
  {
    poNumber: "PO-88405", vendor: "Keystone Fastener Supply (fictional)", orderDate: "2026-12-01", promiseDate: "2026-12-10",
    status: "Partially Received", buyer: "Tom Becker",
    lines: [
      { line: 1, partNumber: "BOLT-A325-3/4X2", qtyOrdered: 20, qtyReceived: 8, unitCost: 94.0, jobId: "J-24117" },
    ],
  },
  {
    poNumber: "PO-88398", vendor: "Weldco Industrial Supply (fictional)", orderDate: "2026-11-20", promiseDate: "2026-11-27",
    status: "Received", buyer: "Tom Becker",
    lines: [
      { line: 1, partNumber: "WIRE-E71T-1-045", qtyOrdered: 24, qtyReceived: 24, unitCost: 118.0, jobId: null },
    ],
  },
  {
    poNumber: "PO-88431", vendor: "Tri-County Steel Service (fictional)", orderDate: "2026-12-15", promiseDate: "2027-01-08",
    status: "Open", buyer: "Rachel Ortiz",
    lines: [
      { line: 1, partNumber: "C10X15.3-20", qtyOrdered: 10, qtyReceived: 0, unitCost: 288.0, jobId: null },
      { line: 2, partNumber: "PRIMER-GRAY-5G", qtyOrdered: 8, qtyReceived: 0, unitCost: 205.0, jobId: null },
    ],
  },
];
