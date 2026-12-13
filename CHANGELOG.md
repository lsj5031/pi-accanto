# Changelog

## 0.6.0

- Experimental Firefox desktop 153+ support ships as an unsigned XPI alongside
  the Chrome ZIP. Use Developer Edition or Nightly for persistent installation
  in a profile that allows unsigned add-ons.
- Firefox opens the full chat in its native sidebar from the toolbar. The website
  companion opens the full chat in a compact window. Firefox's native PDF viewer
  requires explicit PDF-file attachment. Signed distribution and ESR support remain
  unqualified.
- Fail-closed document identity/injection checks, companion navigation revocation,
  Firefox shortcut settings and gesture-safe service-permission restoration.

## 0.5.2

- Install or update with the new `install-pi-accanto.ps1` (Windows) /
  `install-pi-accanto.sh` (macOS/Linux) scripts shipped with each release:
  they download the latest ZIP, verify `SHA256SUMS`, extract into a
  permanent folder, and open `chrome://extensions`.
- Page images hosted on other origins (for example X post photos) are now
  actually attached: cross-origin fetches try without credentials first,
  since credentialed requests are rejected for wildcard-CORS CDNs. The
  **What the model sees** preview now reports unavailable images instead
  of failing silently.

## 0.5.1

- Page reads can now include the article's images. With **Page images** set to
  Smart (the default) or All in Settings, `inspect_tab` returns Defuddle-
  normalised Markdown plus labelled image blocks in page order for
  image-capable models; icons, tracking pixels and duplicates are dropped,
  capped at 10 images and 6 MiB per read. Off keeps text-only reads, and
  Code Mode stays text-only.
- **What the model sees** preview shows exactly the text and images a page
  read sends, reusing the same cached normalisation.
- Each model request re-reads the page fresh, and the embedded PDF viewer's
  notice is kept in the page note.

## 0.5.0

- Delete individual chats from **Your chats**, or clear all local chats, drafts,
  and saved settings from Settings.
- Export all chat histories and settings to one JSON file. Import it to merge
  chats as read-only archives or replace local data. Saved API keys are excluded.
- Removing all-site access asks to retain access for the configured model and
  saved search provider. Saving a new search key requests access in the same click.

## 0.4.3

- Model, PDF and web-source requests from the embedded companion no longer
  inherit a site's `upgrade-insecure-requests` policy, so plain-HTTP LAN servers
  work on sites such as GitHub.
- Connect detects an `https://` LAN endpoint that only answers plain HTTP and
  offers a one-click switch to the matching `http://` URL.
- The keyboard shortcuts dialog no longer triggers Chrome's cross-origin
  autofocus warning.

## 0.4.2

- **解读一下** replaces **解释一下** on the empty chat and sends its prompt on
  the first click, without a second click on Send.

## 0.4.1

- Open the companion’s **…** menu to switch chats, open the current chat in a tab, or go to Settings.
- Your messages now appear in right-aligned bubbles. Reply status appears beside the send controls.

## 0.4.0

### Interface polish

- Dark mode follows the system setting, in the panel and the companion button.
- The empty chat is centred instead of clipped, long replies are capped at a
  readable measure, and reader copy and status text meet contrast guidance.
- The transcript is no longer one live region; speaker labels are announced and
  completion is announced once.
- Model errors lead with the cause and the next step. A reply that streamed
  before the failure stays readable above the error instead of vanishing.
- Saved chats show when they were last used and a one-line preview, most
  recently used first. **Reset chat** asks for a second click because it clears
  additional sources.
- The page chip now reads **This page · …**; history entries no longer share its
  label. The "leaving this page stops replies" notice appears only while a reply
  runs or a draft exists, and offers the tab hand-off only before sending.
- The empty page offers **解释一下** beside **Summarize**. The launcher has a
  hover close button, and **Forget key** is no longer styled as a primary action.

## 0.3.0

- Direct GitHub Releases ZIP downloads, SHA-256 checksums and a manual update link.
- Portable local conversation backups with selected PDF, text and image bytes.
  Restore creates read-only archived chats with readable history and downloadable
  sources, never resumable tasks or live tab bindings. Credentials and model/search
  settings are excluded structurally; private content may still contain secrets.
- Stable unpacked extension identity retained. Back up before updating in the same
  permanent folder, stop work, reload the extension and refresh pages. Session-only
  keys need reentry. Schemas may evolve; downgrades are unsupported.
