import { NextResponse } from "next/server";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

export async function GET() {
  for (const directory of [
    path.resolve(process.cwd(), "artifacts/evaluations"),
    path.resolve(process.cwd(), "../../artifacts/evaluations"),
  ]) {
    try {
      const files = (await readdir(directory))
        .filter(
          (file) => file.startsWith("baseline_") && file.endsWith(".json"),
        )
        .sort();
      const reports = await Promise.all(
        files.map(async (file) =>
          JSON.parse(await readFile(path.join(directory, file), "utf8")),
        ),
      );
      return NextResponse.json(
        { reports },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      /* Try the alternate app-root layout. */
    }
  }
  return NextResponse.json(
    { reports: [] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
