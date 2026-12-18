<h1 align="center">Pi Accanto</h1>

<p align="center"><strong>A little help, right beside what you're reading.</strong><br>
An assistant that opens beside the page in Chrome and Firefox.</p>

<p align="center">
  <a href="https://lsj5031.github.io/pi-accanto/"><img alt="Website" src="https://img.shields.io/badge/website-lsj5031.github.io%2Fpi--accanto-5b7f4d"></a>
  <a href="https://github.com/lsj5031/pi-accanto/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/lsj5031/pi-accanto?color=5b7f4d"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5b7f4d"></a>
  <a href="https://github.com/lsj5031/pi-accanto/actions/workflows/ci.yml"><img alt="Build and fixture tests" src="https://github.com/lsj5031/pi-accanto/actions/workflows/ci.yml/badge.svg"></a>
</p>

---

Ask about a page, make sense of a PDF, check a total or research a question.
Accanto opens beside the page you are reading. In Chrome it tucks into a small
companion in the corner. In Firefox the toolbar opens a sidebar, and the
companion opens a compact window. *Accanto* means "beside" in Italian.

It is a browser extension, not a cloud service. There is no Pi account and no
Pi server. You connect your own AI model and API key, and the extension runs
in your browser.

![A 25-second Accanto demo: meet the companion, ask about a booking, inspect Code Mode, search the web and approve a source](docs/media/pi-accanto-promo.gif)

[Watch the 25-second promo](docs/media/pi-accanto-promo.mp4) ·
[WebM](docs/media/pi-accanto-promo.webm) ·
[Website](https://lsj5031.github.io/pi-accanto/)

Recorded in the real extension with a live model, real search results and source
reading. The booking is fictional and waiting times are shortened; this is a
feature demo, not a speed benchmark. Made with
[Brag](https://github.com/latent-spaces/brag).

## What it can help with

| You're looking at… | Try asking… |
| --- | --- |
| A booking or order | "What's my total, and when can I cancel?" |
| A long article | "Summarize the main points. What should I follow up on?" |
| A contract or PDF | "What do I need to do, and by when? Include page numbers." |
| A claim you want to check | "Look for supporting evidence on the web. Cite the sources." |
| A draft in a text field | "Replace this with a friendly, concise reply." |

Follow-ups work naturally: each page-chat message includes a fresh excerpt of
the attached page. Accanto can search later sections when the first excerpt is
not enough. Text replacements stay in the field for you to review. Accanto
never clicks Submit.

## Key features

- **Ask about the page beside you.** The companion sits on the page you are
  reading. You do not switch tabs or copy text by hand. One click opens it, and
  the page-context chip shows which page it will use.
- **Bring sources together.** Use **+** beside the page chip to attach PDFs,
  images or text files, or pick another open tab. You can also drop files into
  Accanto or paste an image. Up to 10 extra sources, 16 MiB per file, 48 MiB
  total. PDFs keep page numbers, and scans can use a vision model.
- **Search the web and read the sources.** Search works out of the box with
  Exa's shared service, with no search key. You can also use your own TinyFish or
  Brave key. Accanto can read the full text of results it found for the current
  task. Shared search limits sometimes make the default service unavailable.
- **Check the calculation with Code Mode.** For totals, comparisons and
  multi-step reading, the model can run a short JavaScript program in a local
  QuickJS sandbox. The sandbox has no direct page, network, file or key access.
  Expand an answer and open **Code Mode** to see the script and its output.
- **Keep your chats.** Each website tab has its own conversation. Saved chats
  stay in your browser profile, and you can open a chat in a tab for work that
  must survive navigation. Backups and export are local JSON files.
- **Keyboard friendly.** **Alt + Shift + Q** opens Accanto, **Alt + Shift + D**
  enlarges or restores it, and **Alt + Shift + S** opens the current chat in a
  tab (**Option** on Mac). Dark mode follows your system setting.

![Accanto reads a sample booking, calculates its total and explains the cancellation deadline](docs/screenshots/companion-answer.png)

## Install

You need a supported browser and an **AI provider's API key**. OpenAI,
Anthropic, Google Gemini and OpenAI-compatible servers are supported. Your
provider may charge for use. A chat subscription usually does not include an
API key.

There is no Chrome Web Store or Edge Add-ons listing yet. You install the
extension from a release ZIP or from source. Chrome is the tested browser.
Edge uses the same extension format but is not verified.

### Chrome (recommended)

**Option A: installer script.** It downloads the
[latest release](https://github.com/lsj5031/pi-accanto/releases/latest), checks
`SHA256SUMS`, extracts the extension into a permanent folder and opens
`chrome://extensions`. Download and read the script before you run it. Do not
pipe it straight into a shell.

```powershell
Invoke-WebRequest https://raw.githubusercontent.com/lsj5031/pi-accanto/main/scripts/install-pi-accanto.ps1 -OutFile .\install-pi-accanto.ps1
powershell -ExecutionPolicy Bypass -File .\install-pi-accanto.ps1
```

```sh
curl -fsSL https://raw.githubusercontent.com/lsj5031/pi-accanto/main/scripts/install-pi-accanto.sh -o install-pi-accanto.sh
chmod +x install-pi-accanto.sh
./install-pi-accanto.sh
```

Then enable **Developer mode** if needed, choose **Load unpacked** (first time)
or **Reload** (update), and refresh your webpages. Chrome does not let a script
click these buttons for you.

**Option B: manual download.** This needs no Node.js.

1. Open [Latest release](https://github.com/lsj5031/pi-accanto/releases/latest)
   and download **`pi-accanto-VERSION.zip`** and **`SHA256SUMS`**.
2. Compare the ZIP's SHA-256 hash with its entry in `SHA256SUMS`, then extract
   the ZIP into a permanent folder.
3. Open `chrome://extensions`, enable **Developer mode**, choose **Load
   unpacked**, and select the extracted folder that contains `manifest.json`.
4. Open a normal webpage and click **Pi Accanto** in Chrome's extensions menu.

GitHub's **Source code (zip)** download is not a ready-built extension.

**Option C: build from source.** This needs **Node.js 22 or later**.

```sh
npm ci
npm run build
```

Then load the `dist` folder with **Load unpacked**. Select `dist`, not the
project folder.

For Edge, open `edge://extensions`, enable **Developer mode**, and use **Load
unpacked** with the same extracted folder.

### Firefox desktop (experimental)

The Firefox build needs **Firefox 153 or later**. Download the unsigned
**`pi-accanto-VERSION-firefox.xpi`** and `SHA256SUMS` from the
[latest release](https://github.com/lsj5031/pi-accanto/releases/latest), then
check the XPI's SHA-256 hash.

- **Developer Edition or Nightly** can keep Accanto across restarts. In a
  profile that allows unsigned add-ons, open `about:addons`, choose **Tools for
  all add-ons → Install Add-on From File…**, select the XPI, and confirm.
- **Regular Firefox** can load the XPI for the current session only. Open
  `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on…**,
  and select the XPI.

Click **Pi Accanto** in the toolbar to open the sidebar. On allowed sites, the
floating button opens the chat in a compact window. To read a PDF from Firefox's
own viewer, attach the PDF file in chat. See
[Firefox notes](docs/verification/firefox.md).

### Connect your AI model

1. Open a webpage and click the companion, then choose **Connect model**.
2. Pick your provider format, enter the model ID and API key, and click
   **Connect**. Accept Chrome's permission request if asked.
3. Check that a real reply works. **Connected to …** only means the model list
   loaded. It does not test chat access.

| Model API | API base URL | What to enter |
| --- | --- | --- |
| OpenAI · Responses | `https://api.openai.com/v1` | Your OpenAI API key and an exact model ID. |
| Anthropic · Messages | `https://api.anthropic.com` | Your Anthropic API key and model ID. Do not add `/v1`. |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | Your Gemini Developer API key and model ID. |
| Chat Completions | Your server's base URL, usually ending in `/v1` | An OpenAI-compatible server's key and model ID. |

The model needs streaming and tool calling. Keys are remembered on this device
by default. Uncheck **Remember API key on this device** before connecting to
keep a key for this browser session only.

You can try the browser tools without an AI key under **Settings → Developer
tools → Offline scripted check → Connect**. Replies are scripted.

### Update

Back up the chats you need first. Then run the installer script again, or
verify the new ZIP and extract it into the same folder. Reload the extension at
`chrome://extensions` and refresh your webpages. Session-only keys must be
entered again. Nothing checks for updates or downloads code in the background.

## Privacy and permissions

Read the full [data and privacy notes](PRIVACY.md). The short version:

- **Your chosen model receives your messages and page evidence.** That includes
  your question, relevant chat history, the attached page title, URL and a
  fresh excerpt of the page. If you attach files, the model receives the parts
  it reads or the image bytes it requests.
- **Search queries go to your search provider.** Exa by default, or TinyFish or
  Brave if you choose them. Reading a search result contacts that website
  directly. It sends no cookies and rejects redirects.
- **There is no Pi backend, no account and no analytics exporter.** Chats,
  attached files, settings and remembered keys stay in your browser profile.
  They are not encrypted, and backups are plain JSON files. Protect them.
- **Code Mode stays local.** Its sandbox has no direct page, network, file,
  credential or form-editing access. It only gets the approved reading and
  search tools.
- **Accanto does not act on its own.** It can read, search, calculate and
  replace an ordinary text field after you ask. It has no submit, send, pay,
  click or navigation tool.

Extension permissions in the manifest:

| Permission | Plain meaning |
| --- | --- |
| `tabs` | List tab titles and URLs in the tab picker, and manage the companion per tab. Only a tab you pick is attached. |
| `activeTab` | Read the tab you are on after you click the extension. |
| `scripting` | Show the companion button and read the attached page with the page tool. |
| `storage` | Save chats, settings and keys locally on this device. |
| `file:///*` | Optional access for local PDFs when you allow file URLs in Chrome. |
| `https://mcp.exa.ai/*` | The default shared Exa web search service. |
| `http://*/*`, `https://*/*` (optional) | Website access you grant per site or for all sites. This lets Accanto read a page, show the companion and read search results. |

You can allow sites one by one, allow all sites in Settings, hide the companion
on a site, revoke access in Chrome, or use **Delete all local data** in Settings.
Removing the extension deletes its local data.

## Known limits

- **This is an early release.** Chrome is the tested browser. Edge is not
  verified, and Firefox support is experimental. Unattended use with all views
  closed is not verified.
- **Results depend on your model.** Model quality, context limits and provider
  quotas vary. Long documents have reading limits. Unknown or custom models
  default to text-only.
- **Some content needs another approach.** Scanned PDFs and diagrams need a
  vision-capable model for visual reading. This is not OCR. Password fields are
  excluded. Login walls, expired links and site rules can block a source read.
- **Chrome's own pages cannot be read.** Local PDFs need **Allow access to file
  URLs** in the extension's Chrome settings. Opening Accanto from the New Tab
  page starts a chat with no page attached.
- **Navigating or reloading a page ends its reply.** Saved history returns, but
  an interrupted reply does not resume. Use **Open in a tab** for work that
  must survive navigation.
- **Shared search has limits.** The default Exa service can be rate-limited or
  unavailable. Add your own search key or use **Open search in browser**.
- **No automatic update and no downgrade path.** Update by hand. Back up chats
  before an update. Backups are read-only archives and cannot resume tasks or
  live tabs.

## Everyday use

| Want to… | Here's how |
| --- | --- |
| Open Accanto | Click the companion, press **Alt + Shift + Q** (**Option** on Mac), or click the toolbar icon. |
| Put it away | Click **−** or press **Escape**. A running reply keeps going. |
| Move or resize it | Drag the small grip at the top. Press **Alt + Shift + D** or use the expand icon to enlarge and restore. |
| Switch or reset chats | Open **…** in the header. **Reset chat** asks for a second click because it clears extra sources. |
| Change page context | Open the page-context chip and choose **Web only** or **Use this page**. Unsent drafts are kept. |
| Keep working while you navigate | Choose **… → Open in a tab** or press **Alt + Shift + S** before you start the reply. Keep that tab open. |
| Hide the companion on a site | Click **×** on the hover button, or right-click it and choose **Hide on this site**. Restore it in Settings. |
| Change shortcuts | Open `chrome://extensions/shortcuts`, or click **?** in the header. |

Saved chats stay in your browser profile. To move them, open the chat in a tab
and use **Settings → Save this chat backup**. The backup is a local, unencrypted
JSON file. It does not include API keys or model settings. Restores are
read-only archives, not live chats. Use **Delete** on a chat, or **Delete all
local data** in Settings, to remove saved data. Full details are in the
[privacy notes](PRIVACY.md).

## Feedback and help

Found a bug or have an idea? Open an
[issue](https://github.com/lsj5031/pi-accanto/issues). The
[open roadmap issue](https://github.com/lsj5031/pi-accanto/issues/1) lists known
gaps. Never attach private chats, API keys or backups to an issue.

| Problem | What to try |
| --- | --- |
| The companion is missing | Click the extension's toolbar icon. Allow the site for automatic appearance. Restore hidden sites under **Settings → Companion**. |
| **Send** is disabled | Connect a model in Settings. Check the URL, model ID and API key. |
| A key disappeared | Session-only keys expire when Chrome restarts. Re-enter it with **Remember API key on this device** checked. |
| Accanto can't read a page | Allow the site and attach it with the context chip. Chrome and other extensions' pages can't be read. |
| Search fails | Check the provider, key and quota, or choose **Open search in browser**. |
| A custom model server returns **403** | Allow `chrome-extension://iojliefpiallbakabkahmiaadgmlfjkf` in the server's origin policy. Keep authentication on. |

More detail is in [Everyday use](#everyday-use) below and on the
[website](https://lsj5031.github.io/pi-accanto/).

## Contributing

Built with Pi Durable, Pi AI, QuickJS and PDF.js, with locally bundled
Basecoat controls. No remote scripts, fonts or styles load for the UI. See
[Contributing](CONTRIBUTING.md) for build and test commands. Original code and
companion artwork are [MIT licensed](LICENSE). See
[Third-party notices](THIRD_PARTY_NOTICES.md) before redistributing a prebuilt
extension.
