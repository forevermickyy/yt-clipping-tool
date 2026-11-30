import { clerkClient } from "@clerk/nextjs/server";

type PaystackTransaction = {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  customer?: { email?: string };
  plan?: string | { plan_code?: string };
  subscription?: {
    subscription_code?: string;
    email_token?: string;
  } | null;
  metadata?: Record<string, unknown> | null;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export async function verifyPaystackTransaction(reference: string): Promise<PaystackTransaction> {
  if (!/^[\w.-]{5,100}$/.test(reference)) throw new Error("Invalid payment reference.");

  const secret = requiredEnv("PAYSTACK_SECRET_KEY");
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${secret}` }, cache: "no-store" },
  );
  const result = (await response.json()) as {
    status: boolean;
    message?: string;
    data?: PaystackTransaction;
  };

  if (!response.ok || !result.status || !result.data) {
    throw new Error("Paystack could not verify this transaction.");
  }

  const transaction = result.data;
  const planCode = typeof transaction.plan === "string"
    ? transaction.plan
    : transaction.plan?.plan_code;
  const amount = Number(requiredEnv("PAYSTACK_EXPECTED_AMOUNT_SUBUNITS"));
  const currency = requiredEnv("PAYSTACK_CURRENCY");
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error("PAYSTACK_EXPECTED_AMOUNT_SUBUNITS must be a positive integer.");
  }

  if (
    transaction.status !== "success" ||
    planCode !== requiredEnv("PAYSTACK_PLAN_CODE") ||
    transaction.amount !== amount ||
    transaction.currency !== currency
  ) {
    throw new Error("Payment does not match the configured premium plan.");
  }

  return transaction;
}

export async function activatePremium(
  userId: string,
  transaction: PaystackTransaction,
  subscription?: PaystackTransaction["subscription"],
): Promise<void> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const existing = user.privateMetadata;
  const processedReferences = Array.isArray(existing.processedPaystackReferences)
    ? existing.processedPaystackReferences.filter((value): value is string => typeof value === "string")
    : [];
  const alreadyProcessed = processedReferences.includes(transaction.reference);
  let premiumUntil = typeof existing.premiumUntil === "string" ? existing.premiumUntil : "";

  if (!alreadyProcessed) {
    const currentExpiry = Date.parse(premiumUntil);
    const start = new Date(Math.max(Date.now(), Number.isFinite(currentExpiry) ? currentExpiry : 0));
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(day, lastDay));
    premiumUntil = start.toISOString();
  }

  const subscriptionData = subscription ?? transaction.subscription;
  const hasSubscriptionDetails = typeof subscriptionData?.subscription_code === "string" &&
    typeof subscriptionData.email_token === "string";
  if (alreadyProcessed && !hasSubscriptionDetails) return;

  const privateMetadata: Record<string, unknown> = {
    premiumUntil,
    processedPaystackReferences: alreadyProcessed
      ? processedReferences
      : [...processedReferences, transaction.reference].slice(-50),
  };
  const publicMetadata: Record<string, unknown> = { premiumUntil };
  if (hasSubscriptionDetails) {
    privateMetadata.subscriptionCode = subscriptionData.subscription_code;
    privateMetadata.subscriptionEmailToken = subscriptionData.email_token;
  }
  if (!alreadyProcessed) {
    privateMetadata.subscriptionStatus = "active";
    publicMetadata.subscriptionStatus = "active";
  }

  await client.users.updateUserMetadata(userId, {
    privateMetadata,
    publicMetadata,
  });
}
