import { timingSafeEqual } from "node:crypto";
import { sendDueEmailDigests } from "@/app/_lib/email-digest";

async function dispatch(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ message: "Digest dispatch is not configured" }, { status: 503 });
  }

  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  if (
    expectedBytes.length !== suppliedBytes.length ||
    !timingSafeEqual(expectedBytes, suppliedBytes)
  ) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sendDueEmailDigests();
    return Response.json({ message: "Digest dispatch finished", data: result });
  } catch (error) {
    console.error("Email digest dispatch failed:", error);
    return Response.json({ message: "Digest dispatch failed" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return dispatch(request);
}

export async function POST(request: Request) {
  return dispatch(request);
}
