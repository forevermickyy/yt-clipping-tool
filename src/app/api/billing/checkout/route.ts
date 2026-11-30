import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in before upgrading." }, { status: 401 });

  const email = user.primaryEmailAddress?.emailAddress;
  if (!email) return NextResponse.json({ error: "Add an email address to your account first." }, { status: 400 });

  const secret = process.env.PAYSTACK_SECRET_KEY;
  const plan = process.env.PAYSTACK_PLAN_CODE;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const expectedAmount = Number(process.env.PAYSTACK_EXPECTED_AMOUNT_SUBUNITS);
  const currency = process.env.PAYSTACK_CURRENCY;
  if (
    !secret || !plan || !appUrl || !currency ||
    !Number.isSafeInteger(expectedAmount) || expectedAmount <= 0
  ) {
    console.error("Paystack checkout configuration is incomplete.");
    return NextResponse.json({ error: "Premium checkout is not configured yet." }, { status: 503 });
  }

  try {
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        amount: expectedAmount,
        currency,
        plan,
        callback_url: new URL("/billing/return", appUrl).toString(),
        metadata: { userId: user.id },
      }),
      cache: "no-store",
    });
    const result = (await response.json()) as {
      status: boolean;
      message?: string;
      data?: { authorization_url?: string };
    };

    if (!response.ok || !result.status || !result.data?.authorization_url) {
      console.error("Paystack checkout initialization failed:", result.message);
      return NextResponse.json({ error: "Could not start checkout. Please try again." }, { status: 502 });
    }

    return NextResponse.json({ authorizationUrl: result.data.authorization_url });
  } catch (error) {
    console.error("Paystack checkout request failed:", error);
    return NextResponse.json({ error: "Could not reach Paystack. Please try again." }, { status: 502 });
  }
}
