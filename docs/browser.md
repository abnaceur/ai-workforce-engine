# Browser Capability

`@1122/browser` provides persistent, worker-owned Playwright sessions with:

```text
open / navigate
click / type
read visible page text
download to workspace
upload from workspace
screenshot to workspace
close
```

The capability accepts a per-worker policy supplied by trusted platform
composition. Policies require explicit exact or subdomain allowlists, reject
URL credentials and non-HTTP schemes, bound operation time, page text, uploads,
downloads, and screenshots, and deny private/link-local/loopback networks by
default. DNS results are checked before navigation and every Playwright request
is routed through the same policy, including redirects and subresources.

Browser contexts block service workers and accept downloads only through the
controlled artifact path. Agents never provide host file paths. Upload bytes
are read through `BrowserArtifactStore`; downloads and screenshots are written
through it. `WorkstationBrowserArtifactStore` verifies the workstation is
running and belongs to the worker before delegating to the workstation-manager
file boundary. The existing manager constrains paths to `/workspace`, enforces
disk quota, rejects symlinks, and caps transfers at 10 MiB.

## Tool permissions and audit

`createBrowserTools()` exposes separate tools and permissions:

```text
browser.open / browser.navigate / browser.close → browser.navigate
browser.click / browser.type                    → browser.interact
browser.read                                    → browser.read
browser.download                                → browser.download
browser.upload                                  → browser.upload
browser.screenshot                              → browser.screenshot
```

Production composition registers these with `ToolRegistry` and invokes them
through `ToolExecutor`. Missing permissions fail closed; every success, failure,
and denial produces the standard correlated immutable tool audit and lifecycle
events. Session IDs are random and are still checked against worker ownership,
so guessing another worker's ID does not grant access.

The Playwright launch function is injectable for an isolated browser runtime;
the default is a headless Chromium launch. No browser object or unrestricted
Playwright page is exposed to agent business logic.
