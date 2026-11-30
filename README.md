# ytclip

ytclip is a Next.js video clipper with Clerk sign-in, Paystack monthly Premium billing, and a Python `yt-dlp`/FFmpeg worker.

Clips are not saved to a library or database. The worker creates each MP4 in the operating system's temporary directory, streams it to the requester as a download, then removes the temporary directory when the transfer completes or is cancelled. Temporary disk space is still required while a clip is being processed and downloaded. Clerk continues to manage account identities and Premium metadata; Paystack continues to handle payments.

## Local development

1. Install Node.js 22.13 or later and Python 3. Install `yt-dlp` and the bundled FFmpeg binary with `python -m pip install yt-dlp imageio-ffmpeg`.
2. Copy `.env.example` to `.env.local`; add your Clerk keys and, if using Premium, a Paystack **monthly GHS plan**.
3. Set `PAYSTACK_PLAN_CODE` to the plan code from Paystack, `PAYSTACK_EXPECTED_AMOUNT_SUBUNITS` to its exact amount in pesewas, and `NEXT_PUBLIC_APP_URL` to the canonical app origin. For example, GHS 49.99 is `4999`.
4. Set `PYTHON_EXECUTABLE` to the Python executable where `yt-dlp` and `imageio-ffmpeg` are installed. On Windows this may be the full path to `python.exe`.
5. Run `npm ci`, then `npm run dev`.

The app runs at `http://localhost:3000`.

## Paystack setup

- Configure the Paystack plan's billing interval as monthly, currency as GHS, and set its plan code and amount in the environment.
- Set the Paystack webhook URL to `https://YOUR_DOMAIN/api/paystack/webhook`.
- Enable the `charge.success` event. Both webhook events and browser returns are verified against Paystack's transaction API before Premium is activated.
- Premium grants one calendar month from the later of now or the account's existing Premium expiry. A successful renewal extends access; an unpaid plan expires automatically. Members can cancel renewal in the app and retain access through the paid period.

## Deploying live

This app runs `yt-dlp` and FFmpeg synchronously and a clip can take several minutes. Deploy it to a Linux VPS or another long-running Node.js host that supports Node.js 22.13+, Python 3, outbound requests to YouTube and Paystack, temporary disk space, and requests lasting up to 15 minutes. A static host or short-timeout serverless function is not suitable for this worker.

1. **Prepare the host.** Install Node.js 22.13 or later and Python 3. Check that the host allows enough CPU, memory, temporary disk space, and request time for the maximum clip length and resolution you offer.
2. **Install the worker dependencies in a virtual environment.** For example:

   ```sh
   python3 -m venv /opt/ytclip-venv
   /opt/ytclip-venv/bin/python -m pip install --upgrade pip yt-dlp imageio-ffmpeg
   ```

3. **Build the app.** Clone the repository onto the host, install dependencies, and build the standalone Next.js output:

   ```sh
   npm ci
   npm run build
   ```

   The build also copies `clip.py` and the static assets into `.next/standalone`.
4. **Configure runtime environment variables securely.** Provide the variables from `.env.example` through the host's secret manager or a root-readable environment file. Set `PYTHON_EXECUTABLE=/opt/ytclip-venv/bin/python`, production Clerk keys, `NEXT_PUBLIC_APP_URL=https://YOUR_DOMAIN`, and production Paystack credentials and plan details. Do not commit `.env.local` or copy it into a public web directory.
5. **Run the standalone server as a managed service.** Set its working directory to the app's `.next/standalone` directory, set `PORT=3000` and `HOSTNAME=127.0.0.1`, and start it with `node server.js`. Use systemd, the host's process manager, or an equivalent service manager so it restarts after a failure or reboot.
6. **Connect the domain with HTTPS.** Point DNS to the host and configure a reverse proxy such as Caddy or Nginx with a valid TLS certificate. Set proxy/read timeouts to at least 900 seconds and ensure proxy buffering does not interfere with the MP4 response stream.
7. **Finish provider configuration.** Add the production domain to Clerk's allowed origins/redirect settings. In Paystack, switch to live credentials and set the webhook URL to `https://YOUR_DOMAIN/api/paystack/webhook`; enable the `charge.success` event.
8. **Smoke-test before launch.** Test sign-in, a permitted 480p download, Premium checkout and webhook activation, cancellation, and a failed/cancelled download. Confirm temporary files disappear after both successful and interrupted transfers.
9. **Protect capacity.** Apply request and concurrency limits at the reverse proxy or host, monitor CPU, memory, temporary disk usage, and logs, and set alerts. Concurrent 4K jobs can consume substantial resources.

The old `data/clips` directory from versions with a saved library is no longer used and is not automatically deleted, to avoid removing existing files without confirmation. Remove any old contents manually if you no longer need them.

## Plans and usage

- Free accounts can create clips up to 10 minutes long at 480p.
- Active Premium accounts can choose 720p, 1080p, 1440p, and 2160p (4K).
- Each successful request returns one MP4 download; the server does not keep a clip library or persistent clip copy.
- Only use videos you own or are authorized to download and edit. Respect the source platform's terms and applicable copyright law.
