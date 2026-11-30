import { createHmac, timingSafeEqual } from "node:crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { activatePremium, verifyPaystackTransaction } from "@/lib/paystack";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    console.error("Paystack webhook received without PAYSTACK_SECRET_KEY configured.");
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }

  const rawBody = await request.text();
  if (rawBody.length > 1_048_576) {
    return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  }
  const signature = request.headers.get("x-paystack-signature") || "";
  const expected = createHmac("sha512", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let event: {
    event?: string;
    data?: {
      reference?: string;
      subscription_code?: string;
      customer?: { email?: string };
      subscription?: { subscription_code?: string; email_token?: string };
    };
  };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid webhook body." }, { status: 400 });
  }
  if (event.event !== "charge.success") return NextResponse.json({ received: true });

  const reference = event.data?.reference;
  if (!reference) return NextResponse.json({ error: "Missing transaction reference." }, { status: 400 });

  try {
    const transaction = await verifyPaystackTransaction(reference);
    const userIdFromMetadata = transaction.metadata?.userId;
    const customerEmail = transaction.customer?.email?.toLowerCase();
    if (!customerEmail) {
      return NextResponse.json({ error: "Payment has no customer email." }, { status: 400 });
    }

    const client = await clerkClient();
    let userId: string;
    if (typeof userIdFromMetadata === "string" && userIdFromMetadata) {
      const user = await client.users.getUser(userIdFromMetadata);
      if (user.primaryEmailAddress?.emailAddress.toLowerCase() !== customerEmail) {
        return NextResponse.json({ error: "Payment customer does not match the account." }, { status: 400 });
      }
      userId = user.id;
    } else {
      const subscriptionCode = event.data?.subscription_code ??
        event.data?.subscription?.subscription_code ??
        transaction.subscription?.subscription_code;
      if (!subscriptionCode) {
        return NextResponse.json({ error: "Payment has no associated account or subscription." }, { status: 400 });
      }
      const { data: users } = await client.users.getUserList({ emailAddress: [customerEmail] });
      const user = users.find((candidate) =>
        candidate.primaryEmailAddress?.emailAddress.toLowerCase() === customerEmail &&
        candidate.privateMetadata.subscriptionCode === subscriptionCode
      );
      if (!user) {
        return NextResponse.json({ error: "Payment subscription is not associated with an account." }, { status: 400 });
      }
      userId = user.id;
    }

    await activatePremium(userId, transaction, event.data?.subscription);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Paystack webhook processing failed:", error);
    return NextResponse.json({ error: "Could not process this payment event." }, { status: 500 });
  }
}
