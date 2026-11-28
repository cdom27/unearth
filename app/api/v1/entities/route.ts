import { NextRequest } from "next/server";
import { apiResponse } from "@/app/api/_lib/build-response";
import { getEntities } from "./_lib/service";

export async function GET(request: NextRequest) {
  try {
    const data = await getEntities(request.nextUrl.searchParams);
    return apiResponse({ message: "Entities fetched", data });
  } catch (error) {
    console.error("Unable to fetch entities:", error);
    return apiResponse({ message: "Unable to fetch entities", data: null }, 500);
  }
}
