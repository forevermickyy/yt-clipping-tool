"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

function VerifyPayment() {
  const searchParams = useSearchParams();
  const reference = searchParams.get("reference");
  const [message, setMessage] = useState(
    reference ? "Confirming your payment…" : "Payment reference is missing. Check your Paystack receipt or try again.",
  );
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (!reference) return;

    let active = true;
    fetch("/api/billing/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference }),
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not verify payment.");
        if (active) {
          setVerified(true);
          setMessage("Premium is active. Your high-resolution clips are ready.");
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setMessage(error instanceof Error ? error.message : "Could not verify payment.");
        }
      });

    return () => {
      active = false;
    };
  }, [reference]);

  return (
    <main className="return-page">
      <div className="return-card">
        <span className={`return-icon ${verified ? "success" : ""}`}>
          {verified ? "✓" : "↗"}
        </span>
        <p className="eyebrow">PAYMENT UPDATE</p>
        <h1>{verified ? "You’re all set." : "One moment."}</h1>
        <p className="return-message" role="status">{message}</p>
        <Link className="button button-primary" href="/">Back to ytclip</Link>
      </div>
    </main>
  );
}

export default function BillingReturnPage() {
  return (
    <Suspense fallback={<main className="return-page"><p>Loading payment status…</p></main>}>
      <VerifyPayment />
    </Suspense>
  );
}
