import { NextResponse } from "next/server";
import { getAuthenticatedUser, hasActivePremium } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to view your account." }, { status: 401 });

  return NextResponse.json({
    premium: hasActivePremium(user.privateMetadata.premiumUntil),
    canCancel: typeof user.privateMetadata.subscriptionCode === "string" &&
      typeof user.privateMetadata.subscriptionEmailToken === "string" &&
      user.privateMetadata.subscriptionStatus !== "cancelled",
    subscriptionCancelled: user.privateMetadata.subscriptionStatus === "cancelled",
  });
}
