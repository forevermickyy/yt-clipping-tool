import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { activatePremium, verifyPaystackTransaction } from "@/lib/paystack";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to verify your payment." }, { status: 401 });

  let reference: unknown;
  try {
    const body = await request.json() as { reference?: unknown };
    reference = body.reference;
  } catch {
    return NextResponse.json({ error: "Invalid payment reference." }, { status: 400 });
  }
  if (typeof reference !== "string") {
    return NextResponse.json({ error: "Invalid payment reference." }, { status: 400 });
  }

  try {
    const transaction = await verifyPaystackTransaction(reference);
    if (transaction.metadata?.userId !== user.id) {
      return NextResponse.json({ error: "This payment belongs to a different account." }, { status: 403 });
    }
    const paymentEmail = transaction.customer?.email?.toLowerCase();
    const accountEmail = user.primaryEmailAddress?.emailAddress.toLowerCase();
    if (!paymentEmail || !accountEmail || paymentEmail !== accountEmail) {
      return NextResponse.json({ error: "Payment email does not match your account." }, { status: 403 });
    }

    await activatePremium(user.id, transaction);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Payment verification failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not verify this payment." },
      { status: 400 },
    );
  }
}
