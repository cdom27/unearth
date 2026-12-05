import { getSession } from "@/app/_lib/auth/server";
import {
  DIGEST_FREQUENCIES,
  getEmailDigestSettings,
  saveEmailDigestSettings,
} from "@/app/_lib/email-digest";
import { apiResponse } from "@/app/api/_lib/build-response";

export async function GET() {
  const session = await getSession();
  if (!session) return apiResponse({ message: "Sign in to manage alerts", data: null }, 401);

  try {
    return apiResponse({
      message: "Email digest settings fetched",
      data: await getEmailDigestSettings(session.user.id),
    });
  } catch (error) {
    console.error("Unable to fetch email digest settings:", error);
    return apiResponse({ message: "Unable to fetch email digest settings", data: null }, 500);
  }
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return apiResponse({ message: "Sign in to manage alerts", data: null }, 401);

  try {
    const body = (await request.json()) as { frequency?: unknown; entityIds?: unknown };
    if (
      typeof body.frequency !== "string" ||
      !DIGEST_FREQUENCIES.includes(body.frequency as (typeof DIGEST_FREQUENCIES)[number]) ||
      !Array.isArray(body.entityIds) ||
      !body.entityIds.every((id) => typeof id === "string")
    ) {
      return apiResponse({ message: "Choose a frequency and valid entities", data: null }, 400);
    }

    await saveEmailDigestSettings(
      session.user.id,
      body.frequency as (typeof DIGEST_FREQUENCIES)[number],
      body.entityIds,
    );
    return apiResponse({
      message: "Email digest settings saved",
      data: await getEmailDigestSettings(session.user.id),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("entity")) {
      return apiResponse({ message: error.message, data: null }, 400);
    }
    console.error("Unable to save email digest settings:", error);
    return apiResponse({ message: "Unable to save email digest settings", data: null }, 500);
  }
}
