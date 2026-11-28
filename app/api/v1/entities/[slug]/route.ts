import { NextRequest } from "next/server";
import { apiResponse } from "@/app/api/_lib/build-response";
import { getEntity } from "../_lib/service";

export async function GET(
  request: NextRequest,
  context: RouteContext<"/api/v1/entities/[slug]">,
) {
  try {
    const { slug } = await context.params;
    const data = await getEntity(slug, request.nextUrl.searchParams);
    if (!data) return apiResponse({ message: "Entity not found", data: null }, 404);
    return apiResponse({ message: "Entity fetched", data });
  } catch (error) {
    console.error("Unable to fetch entity:", error);
    return apiResponse({ message: "Unable to fetch entity", data: null }, 500);
  }
}
