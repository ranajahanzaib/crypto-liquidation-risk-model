import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

export async function GET() {
  for (const file of [
    path.resolve(process.cwd(), "data/manifests/ingestion.json"),
    path.resolve(process.cwd(), "../../data/manifests/ingestion.json"),
  ]) {
    try {
      const manifest = JSON.parse(await readFile(file, "utf8"));
      return NextResponse.json(manifest, {
        headers: { "Cache-Control": "no-store" },
      });
    } catch {
      /* Try the alternate monorepo layout. */
    }
  }
  return NextResponse.json(
    { dataset: "Hydromancer/hyperliquid-reservoir", files: [] },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
