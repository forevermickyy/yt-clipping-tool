"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SignInButton, SignUpButton, UserButton, useUser } from "@clerk/nextjs";
import Link from "next/link";

type Resolution = 480 | 720 | 1080 | 1440 | 2160;
type YouTubePlayer = { getCurrentTime(): number; destroy(): void };

declare global {
  interface Window {
    YT?: {
      Player: new (
        target: HTMLDivElement,
        options: {
          videoId: string;
          origin: string;
          playerVars: { modestbranding: number; rel: number };
          events: { onReady: (event: { target: YouTubePlayer }) => void };
        },
      ) => YouTubePlayer;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

function videoIdFromUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    if (host === "youtu.be") return url.pathname.split("/")[1] || null;
    if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      return url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function formatSeconds(value: number): string {
  const total = Math.max(0, Math.floor(value));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (part: number) => String(part).padStart(2, "0");
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

function Icon({ children }: { children: React.ReactNode }) {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

export function Clipper() {
  const { isLoaded, isSignedIn, user } = useUser();
  const playerTargetRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [url, setUrl] = useState("");
  const [loadedVideoId, setLoadedVideoId] = useState<string | null>(null);
  const [youtubeApiReady, setYoutubeApiReady] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [start, setStart] = useState("00:30");
  const [end, setEnd] = useState("01:20");
  const [label, setLabel] = useState("");
  const [resolution, setResolution] = useState<Resolution>(480);
  const [accountStatus, setAccountStatus] = useState<{
    userId: string;
    isPremium: boolean;
    canCancel: boolean;
    subscriptionCancelled: boolean;
  } | null>(null);
  const [status, setStatus] = useState("");
  const [isError, setIsError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const isPremium = accountStatus !== null && accountStatus.userId === user?.id && accountStatus.isPremium;
  const videoId = useMemo(() => videoIdFromUrl(url.trim()), [url]);

  useEffect(() => {
    let active = true;
    const previousCallback = window.onYouTubeIframeAPIReady;
    const onReady = () => {
      if (active) setYoutubeApiReady(true);
    };
    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.();
      onReady();
    };

    if (window.YT?.Player) onReady();
    else if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        if (active) {
          setIsError(true);
          setStatus("The video preview could not load. Check your connection and try again.");
        }
      };
      document.head.appendChild(script);
    }

    return () => {
      active = false;
      window.onYouTubeIframeAPIReady = previousCallback;
    };
  }, []);

  useEffect(() => {
    if (!loadedVideoId || !youtubeApiReady || !playerTargetRef.current || !window.YT?.Player) return;
    let active = true;
    const player = new window.YT.Player(playerTargetRef.current, {
      videoId: loadedVideoId,
      origin: window.location.origin,
      playerVars: { modestbranding: 1, rel: 0 },
      events: {
        onReady: (event) => {
          if (!active) return;
          playerRef.current = event.target;
          setPlayerReady(true);
        },
      },
    });
    playerRef.current = player;

    return () => {
      active = false;
      playerRef.current = null;
      player.destroy();
    };
  }, [loadedVideoId, youtubeApiReady]);

  useEffect(() => {
    const userId = user?.id;
    if (!isSignedIn || !userId) {
      setAccountStatus(null);
      return;
    }
    let active = true;

    async function loadAccount(accountUserId: string) {
      try {
        const accountResponse = await fetch("/api/account", { cache: "no-store" });
        if (accountResponse.status === 401) return;
        if (!accountResponse.ok) throw new Error("Could not load your account.");
        const account = await accountResponse.json() as {
          premium: boolean;
          canCancel: boolean;
          subscriptionCancelled: boolean;
        };
        if (active) {
          setAccountStatus({
            userId: accountUserId,
            isPremium: account.premium,
            canCancel: account.canCancel,
            subscriptionCancelled: account.subscriptionCancelled,
          });
        }
      } catch (error) {
        if (active) {
          setStatus(error instanceof Error ? error.message : "Could not load your account.");
          setIsError(true);
        }
      }
    }

    void loadAccount(userId);
    return () => {
      active = false;
    };
  }, [isSignedIn, user?.id]);

  async function loadVideo() {
    if (!videoId) {
      setIsError(true);
      setStatus("Paste a valid YouTube link to preview it.");
      return;
    }
    setPlayerReady(false);
    setLoadedVideoId(videoId);
    setIsError(false);
    setStatus("");
  }

  function markTime(field: "start" | "end") {
    const player = playerRef.current;
    if (!player) return;
    const formatted = formatSeconds(player.getCurrentTime());
    if (field === "start") setStart(formatted);
    else setEnd(formatted);
  }

  async function upgrade() {
    if (!isSignedIn) {
      setIsError(true);
      setStatus("Sign in to upgrade your account.");
      return;
    }
    setIsCheckingOut(true);
    setIsError(false);
    setStatus("");
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST" });
      const result = await response.json() as { authorizationUrl?: string; error?: string };
      if (!response.ok || !result.authorizationUrl) throw new Error(result.error ?? "Could not start checkout.");
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setIsError(true);
      setStatus(error instanceof Error ? error.message : "Could not start checkout.");
      setIsCheckingOut(false);
    }
  }

  async function cancelSubscription() {
    if (!window.confirm("Cancel your Premium renewal? Your access remains active until the current billing period ends.")) {
      return;
    }
    setIsCheckingOut(true);
    setIsError(false);
    setStatus("");
    try {
      const response = await fetch("/api/billing/cancel", { method: "POST" });
      const result = await response.json() as { cancelled?: boolean; error?: string };
      if (!response.ok || !result.cancelled) throw new Error(result.error ?? "Could not cancel your plan.");
      setAccountStatus((current) => current ? { ...current, canCancel: false, subscriptionCancelled: true } : current);
      setStatus("Renewal cancelled. Premium stays active until the current billing period ends.");
    } catch (error) {
      setIsError(true);
      setStatus(error instanceof Error ? error.message : "Could not cancel your plan.");
    } finally {
      setIsCheckingOut(false);
    }
  }

  async function createClip() {
    if (!isSignedIn) {
      setIsError(true);
      setStatus("Sign in to create a clip.");
      return;
    }
    if (resolution > 480 && !isPremium) {
      await upgrade();
      return;
    }
    setIsLoading(true);
    setIsError(false);
    setStatus("Creating your clip. Your download will start as soon as it is ready…");
    try {
      const response = await fetch("/api/clip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          start: start.trim(),
          end: end.trim(),
          label: label.trim(),
          maxHeight: resolution,
        }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        if (response.status === 401) throw new Error("Your sign-in session expired. Sign in again and retry.");
        throw new Error(result.error ?? "Could not create this clip.");
      }

      const blob = await response.blob();
      if (blob.size === 0) throw new Error("The clip download was empty. Please try again.");
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const encodedFilename = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const filename = encodedFilename
        ? decodeURIComponent(encodedFilename)
        : `${label.trim() || "clip"}.mp4`;
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setStatus("Your clip is downloading. No copy is kept on the server.");
    } catch (error) {
      setIsError(true);
      setStatus(error instanceof Error ? error.message : "Could not create this clip.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="site-shell" suppressHydrationWarning>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="ytclip home">
          <span className="brand-mark">▶</span> ytclip
        </Link>
        <nav className="topbar-right" aria-label="Account">
          <a className="top-link" href="#pricing">Pricing</a>
          {isLoaded && (isSignedIn
            ? <UserButton />
            : <>
                <SignInButton mode="modal"><button className="button button-quiet" type="button">Sign in</button></SignInButton>
                <SignUpButton mode="modal"><button className="button button-primary" type="button">Get started</button></SignUpButton>
              </>)}
        </nav>
      </header>

      <section className="hero">
        <p className="eyebrow"><span className="eyebrow-dot" /> THE VIDEO CLIPPER FOR YOUR BEST MOMENTS</p>
        <h1>Make the moment <span>yours.</span></h1>
        <p className="hero-copy">Cut the good part. Keep the quality. Your next great clip is just a few timestamps away.</p>
      </section>

      <section className="workspace" aria-label="Video clipper">
        <div className="panel preview-panel">
          <div className="panel-heading">
            <div><h2>Video preview</h2><p className="panel-kicker">Paste a YouTube link to get started</p></div>
            <span className="pill"><span className="pill-dot" /> PREVIEW</span>
          </div>
          <div className="preview-area">
            <div className="preview-grid" />
            {loadedVideoId
              ? <div className="preview-frame"><div ref={playerTargetRef} /></div>
              : <div className="preview-empty"><span className="play-icon">▶</span><span>Your preview appears here</span></div>}
          </div>
          <div className="field-wrap">
            <label className="field-label" htmlFor="youtube-url">YOUTUBE VIDEO URL</label>
            <div className="input-row">
              <input
                className="field"
                id="youtube-url"
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") void loadVideo(); }}
                placeholder="https://youtu.be/..."
                maxLength={2048}
              />
              <button className="button button-quiet" onClick={() => void loadVideo()} type="button">Load</button>
            </div>
          </div>
          <div className="preview-foot">
            <span>
              <button className="time-mark-button" type="button" disabled={!playerReady} onClick={() => markTime("start")}>Set start to playhead</button>
              <button className="time-mark-button" type="button" disabled={!playerReady} onClick={() => markTime("end")}>Set end to playhead</button>
            </span>
            <span><Icon><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon> Up to 10 min · MP4</span>
          </div>
        </div>

        <div className="panel settings-panel">
          <div className="panel-heading">
            <div><h2>Clip settings</h2><p className="panel-kicker">Dial in your perfect cut</p></div>
            <span className="pill">{isPremium ? <><span className="pill-dot" /> PREMIUM</> : "FREE PLAN"}</span>
          </div>
          <div className="form-body">
            {isLoaded && !isSignedIn
                ? <div className="auth-notice">Sign in to create a clip. Your download is temporary and is not saved to a library.</div>
                : null}
            <div className="two-col">
              <div className="setting-field">
                <label className="field-label" htmlFor="clip-start">START TIME</label>
                <div className="input-with-icon">
                  <input className="field" id="clip-start" value={start} onChange={(event) => setStart(event.target.value)} placeholder="00:30" />
                  <span className="input-suffix">IN</span>
                </div>
              </div>
              <div className="setting-field">
                <label className="field-label" htmlFor="clip-end">END TIME</label>
                <div className="input-with-icon">
                  <input className="field" id="clip-end" value={end} onChange={(event) => setEnd(event.target.value)} placeholder="01:20" />
                  <span className="input-suffix">OUT</span>
                </div>
              </div>
            </div>
            <div className="setting-field">
              <label className="field-label" htmlFor="clip-label">CLIP NAME <span style={{ color: "#717b74", fontWeight: 400 }}>(OPTIONAL)</span></label>
              <input className="field" id="clip-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="e.g. The winning moment" maxLength={80} />
            </div>
            <div className="setting-field">
              <label className="field-label" htmlFor="clip-resolution">VIDEO QUALITY</label>
              <select
                className="select"
                id="clip-resolution"
                value={resolution}
                onChange={(event) => setResolution(Number(event.target.value) as Resolution)}
              >
                <option value={480}>480p · Free</option>
                <option value={720}>720p · Premium</option>
                <option value={1080} disabled={!isPremium}>1080p · Premium{!isPremium ? " · Locked" : ""}</option>
                <option value={1440} disabled={!isPremium}>1440p · Premium{!isPremium ? " · Locked" : ""}</option>
                <option value={2160} disabled={!isPremium}>4K · Premium{!isPremium ? " · Locked" : ""}</option>
              </select>
            </div>
            {!isPremium && <p className="premium-note"><Icon><path d="M12 3 4 7v5c0 5 3.4 8 8 9 4.6-1 8-4 8-9V7l-8-4Z" /><path d="m9 12 2 2 4-4" /></Icon> 720p, 1080p, 1440p &amp; 4K are included with Premium.</p>}
            {isPremium && accountStatus?.canCancel && (
              <button className="button button-quiet cancel-button" type="button" onClick={() => void cancelSubscription()} disabled={isCheckingOut}>
                Cancel monthly renewal
              </button>
            )}
            {isPremium && accountStatus?.subscriptionCancelled && (
              <p className="premium-note">Your renewal is cancelled; Premium remains active through this billing period.</p>
            )}
            <button
              className="button button-primary form-button"
              onClick={() => void createClip()}
              disabled={isLoading || isCheckingOut || !isLoaded}
              type="button"
            >
              {isLoading ? "Creating your clip…" : isCheckingOut ? "Opening secure checkout…" : resolution > 480 && !isPremium ? "✦  Unlock premium quality" : "✂  Create my clip"}
            </button>
            <p className={`form-status${isError ? " error" : ""}`} role="status" aria-live="polite">{status}</p>
            <p className="form-subtext">Only clip videos you own or have permission to use.</p>
          </div>
        </div>
      </section>

      <section className="pricing-row" id="pricing" aria-label="Plan benefits">
        <article className="benefit"><span className="benefit-icon">✂</span><div><strong>Free to start</strong><p>Make clips in 480p and download them immediately.</p></div></article>
        <article className="benefit"><span className="benefit-icon">✦</span><div><strong>Premium picture</strong><p>Upgrade for 720p, Full HD, 1440p and crisp 4K downloads.</p></div></article>
        <article className="benefit"><span className="benefit-icon">↻</span><div><strong>One simple plan</strong><p>Monthly Premium billing, paid securely through Paystack.</p></div></article>
      </section>

      <footer className="footer">
        <span>© {new Date().getFullYear()} ytclip · Made for the moments that matter.</span>
        <span className="you-tube-note">Use only content you have permission to download.</span>
      </footer>
    </main>
  );
}
