import { apiResponse } from "@/app/api/_lib/build-response";
import { getEntityRun } from "@/app/api/v1/articles/_lib/entity-extraction";

export async function GET(_request: Request, context: RouteContext<"/api/v1/entity-extraction-runs/[id]">) {
  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return apiResponse({ message: "Invalid extraction run", data: null }, 400);
    const data = await getEntityRun(id);
    return data
      ? apiResponse({ message: "Entity extraction run fetched", data })
      : apiResponse({ message: "Entity extraction run not found", data: null }, 404);
  } catch (error) {
    console.error("Unable to fetch entity extraction run:", error);
    return apiResponse({ message: "Unable to fetch entity extraction run", data: null }, 500);
  }
}
