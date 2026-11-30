import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to manage your plan." }, { status: 401 });

  const subscriptionCode = user.privateMetadata.subscriptionCode;
  const emailToken = user.privateMetadata.subscriptionEmailToken;
  const subscriptionStatus = user.privateMetadata.subscriptionStatus;
  if (subscriptionStatus === "cancelled") {
    return NextResponse.json({ cancelled: true });
  }
  if (typeof subscriptionCode !== "string" || typeof emailToken !== "string") {
    return NextResponse.json({ error: "Subscription details are not available yet. Try again shortly." }, { status: 409 });
  }

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    console.error("Paystack cancellation requested without PAYSTACK_SECRET_KEY configured.");
    return NextResponse.json({ error: "Billing management is not configured." }, { status: 503 });
  }

  try {
    const response = await fetch("https://api.paystack.co/subscription/disable", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code: subscriptionCode, token: emailToken }),
      cache: "no-store",
    });
    const result = await response.json() as { status: boolean; message?: string };
    if (!response.ok || !result.status) {
      console.error("Paystack subscription cancellation failed:", result.message);
      return NextResponse.json({ error: "Paystack could not cancel this subscription." }, { status: 502 });
    }

    const client = await clerkClient();
    await client.users.updateUserMetadata(user.id, {
      privateMetadata: { subscriptionStatus: "cancelled" },
      publicMetadata: { subscriptionStatus: "cancelled" },
    });
    return NextResponse.json({ cancelled: true });
  } catch (error) {
    console.error("Subscription cancellation request failed:", error);
    return NextResponse.json({ error: "Could not cancel your subscription. Please try again." }, { status: 502 });
  }
}
