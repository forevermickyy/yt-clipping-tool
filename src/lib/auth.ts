import { auth, clerkClient } from "@clerk/nextjs/server";

export async function getAuthenticatedUser() {
  const { userId } = await auth();
  if (!userId) return null;

  const client = await clerkClient();
  return client.users.getUser(userId);
}

export function hasActivePremium(premiumUntil: unknown): boolean {
  if (typeof premiumUntil !== "string") return false;
  const expiry = Date.parse(premiumUntil);
  return Number.isFinite(expiry) && expiry > Date.now();
}
