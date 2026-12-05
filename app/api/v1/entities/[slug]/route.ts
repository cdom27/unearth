import { apiResponse } from "@/app/api/_lib/build-response";
import { getTopicPage } from "../_lib/service";

export async function GET(
  _request: Request,
  context: RouteContext<"/api/v1/entities/[slug]">,
) {
  try {
    const { slug } = await context.params;
    const data = await getTopicPage(slug);
    if (!data) {
      return apiResponse({ message: "Entity not found", data: null }, 404);
    }
    return apiResponse({ message: "Entity fetched", data });
  } catch (error) {
    console.error("Unable to fetch entity:", error);
    return apiResponse({ message: "Unable to fetch entity", data: null }, 500);
  }
}
