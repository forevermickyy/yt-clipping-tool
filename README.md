# ytclip

ytclip is a Next.js video clipper with Clerk sign-in, Paystack monthly Premium billing, and a Python `yt-dlp`/FFmpeg worker.

Clips are not saved to a library or database. The worker creates each MP4 in the operating system's temporary directory, streams it to the requester as a download, then removes the temporary directory when the transfer completes or is cancelled. Temporary disk space is still required while a clip is being processed and downloaded. Clerk continues to manage account identities and Premium metadata; Paystack continues to handle payments.

## Local development

1. Install Node.js 22.13 or later and Python 3. Install `yt-dlp` and its bundled FFmpeg binary with `python3 -m pip install yt-dlp imageio-ffmpeg`.
2. Copy `.env.example` to `.env.local`; add your Clerk keys and, if using Premium, a Paystack **monthly GHS plan**.
3. Set `PAYSTACK_PLAN_CODE` to the plan code from Paystack, `PAYSTACK_EXPECTED_AMOUNT_SUBUNITS` to its exact amount in pesewas, and `APP_URL` to the canonical app origin. For example, GHS 49.99 is `4999`.
4. Set `PYTHON_EXECUTABLE` to the Python executable where `yt-dlp` and `imageio-ffmpeg` are installed. On Windows this may be the full path to `python.exe`.
5. Run `npm ci`, then `npm run dev`.

The app runs at `http://localhost:3000`. The worker uses `python3` unless `PYTHON_EXECUTABLE` is set.

## Paystack setup

- Configure the Paystack plan's billing interval as monthly, currency as GHS, and set its plan code and amount in the environment.
- Set the Paystack webhook URL to `https://YOUR_DOMAIN/api/paystack/webhook`.
- Enable the `charge.success` event. Both webhook events and browser returns are verified against Paystack's transaction API before Premium is activated.
- Premium grants one calendar month from the later of now or the account's existing Premium expiry. A successful renewal extends access; an unpaid plan expires automatically. Members can cancel renewal in the app and retain access through the paid period.

## Deploying live

The clip worker runs synchronously for up to 15 minutes and needs Python 3, FFmpeg, temporary disk space, and outbound access to YouTube and Paystack. The included Dockerfile supplies the worker dependencies. A paid Render web service is a straightforward first host; its web services support long responses and Docker deployments. Keep request and concurrency limits in place because each clip occupies server resources until its download finishes.

1. **Commit and push the deployment files.** Push the `Dockerfile`, `.dockerignore`, and `requirements-worker.txt` along with the app changes to GitHub.
2. **Create a Render web service.** In Render, choose **New → Web Service**, connect the GitHub repository and branch, select **Docker**, and use the root `Dockerfile`. Choose an always-on paid plan with enough CPU, memory, and temporary disk for the clip sizes you offer. No persistent disk is required because clips are temporary.
3. **Set service environment variables.** Add `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` using the production `pk_live_` key, `CLERK_SECRET_KEY` using the matching production `sk_live_` key, `APP_URL=https://YOUR_DOMAIN`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_CODE`, `PAYSTACK_EXPECTED_AMOUNT_SUBUNITS`, and `PAYSTACK_CURRENCY=GHS`. The Dockerfile uses the public Clerk key at build time; keep secret keys out of build arguments and the repository. It sets `PYTHON_EXECUTABLE` inside the container.
4. **Deploy and check the logs.** Render builds the Docker image from each commit and starts the service on its assigned port.
5. **Connect your domain and Clerk production instance.** Add the domain in Render and configure its DNS records. In Clerk, create/activate a production instance for that domain, configure sign-in methods and redirect URLs, then use its production keys in Render. Redeploy after changing the publishable key.
6. **Enable Paystack live mode.** Use the live GHS plan and live secret key. Set the webhook URL to `https://YOUR_DOMAIN/api/paystack/webhook`, enable `charge.success`, and verify delivery from Paystack.
7. **Smoke-test the live site.** Check sign-up/sign-in, a permitted 480p download, Premium checkout, webhook activation, cancellation, and interrupted downloads. Watch logs and CPU, memory, and temporary disk usage while testing concurrent jobs.

Before launch, run the production build and typecheck locally, configure request/concurrency limits, and publish privacy, billing/cancellation, and support information.

## Plans and usage

- Free accounts can create clips up to 10 minutes long at 480p.
- Active Premium accounts can choose 720p, 1080p, 1440p, and 2160p (4K).
- Each successful request returns one MP4 download; the server does not keep a clip library or persistent clip copy.
- Only use videos you own or are authorized to download and edit. Respect the source platform's terms and applicable copyright law.
