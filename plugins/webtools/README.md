# Web tools

Agent tools for the web: search with Kagi Search and read public pages as Markdown with Jina Reader. A Pi Roam equivalent of the `@walterra/pi-web-tools` extension for Pi.

## Trademark notice

Pi is a trademark of Earendil Inc. This project is not affiliated with, endorsed by, or sponsored by Earendil Inc.

See the [Pi Trademark Policy](https://earendil.com/posts/pi-trademark-policy/).

## What it adds

- **Web tools** (`walterra.webtools.tools`): a seeded thing at Global with a switch per tool; a place may override it. Agents see its tools as `walterra__webtools__tools__search` and `walterra__webtools__tools__fetch`, called from code mode scripts.
- **`search`**: Kagi Search results (titles, URLs, snippets) with `limit`, `page`, `safeSearch` and `noCache`. Results are cached for 15 minutes. Kagi calls are paid, so pagination is never automatic.
- **`fetch`**: a public HTTP(S) page as Markdown through Jina Reader, with `maxTokens`, `engine`, `selector` and `noCache`. Pages are cached for an hour, framed as untrusted content, and cut to 2000 lines or 50 KB. Local, private and reserved addresses, credentials in URLs and ports other than 80 and 443 are refused.

## Credentials

The plugin keeps no secret. It sends no `Authorization` header by default: on a machine whose outbound traffic goes through a gateway such as OneCLI, the gateway adds the Kagi and Jina credentials to the requests.

OneCLI writes its proxy settings to the file `BASH_ENV` names, which only bash reads; the Pi worker inherits `BASH_ENV` but not the proxy variables. When no proxy variable is set and that file exports one, each request goes through `node:http(s)` with an agent of its own (`proxyEnv` from that file, and the gateway's CA certificate), so nothing else in the worker is proxied. With the proxy variables set in the environment, or no such file, requests are a plain `fetch`.

Without a gateway, the keys come from the environment of the Pi worker or from 1Password (below).

### 1Password

When `KAGI_API_KEY` (or `JINA_API_KEY`) isn't set, the plugin reads it with the `op` CLI (`op read`), once per worker life:

- `KAGI_API_KEY_OP_REF` / `JINA_API_KEY_OP_REF`: the reference, e.g. `op://Private/Kagi/KAGI_API_KEY`; or
- an env file with `KAGI_API_KEY="op://..."` lines, the kind `op run --env-file` takes: `WEBTOOLS_OP_ENV_FILE`, default `~/.config/secrets.env`.

`KAGI_API_KEY` may itself hold an `op://` reference. `OP_BIN` names the `op` binary (otherwise `op` on the PATH, then `/opt/homebrew/bin/op` and `/usr/local/bin/op`). `op` needs to be signed in (the 1Password app's CLI integration unlocks it with Touch ID); a failure is reported in the tool's error and retried after a minute. A Jina failure is ignored: Jina works anonymously.

Or set these in the environment of the Pi worker:

- `KAGI_API_KEY`: sent to Kagi as a bearer token.
- `JINA_API_KEY`: sent to Jina Reader (optional; Jina works anonymously with lower limits).
- `JINA_READER_URL`: another reader base URL (default `https://r.jina.ai`).

## Enable

```sh
pi-roam plugin on walterra.webtools
```
