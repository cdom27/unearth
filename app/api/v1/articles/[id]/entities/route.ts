import { apiResponse } from "@/app/api/_lib/build-response";
import { getArticleEntityRuns } from "@/app/api/v1/articles/_lib/entity-extraction";

export async function GET(_request: Request, context: RouteContext<"/api/v1/articles/[id]/entities">) {
  try {
    const { id } = await context.params;
    const data = await getArticleEntityRuns(id);
    return apiResponse({ message: "Article entity runs fetched", data });
  } catch (error) {
    console.error("Unable to fetch article entity runs:", error);
    return apiResponse({ message: "Unable to fetch article entity runs", data: null }, 500);
  }
}
