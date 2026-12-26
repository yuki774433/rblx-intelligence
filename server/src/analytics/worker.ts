import { parentPort, workerData } from "node:worker_threads";
import { Db } from "../db/index.ts";
import { computeAnalysis } from "./index.ts";

const { dbPath } = workerData as { dbPath: string };
const db = new Db(dbPath);
try {
  parentPort!.postMessage(computeAnalysis(db, Math.floor(Date.now() / 1000)));
} finally {
  db.close();
}
