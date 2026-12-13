# Control a Mac from Pulsar

Desktop control is off by default. The first supported setup is one Apple silicon Mac, the Tailscale macOS app and one personal phone. The selected phone starts sessions with a passkey. Tagged devices and remote unlock are unavailable.

**Anyone on your Tailscale network who can reach the TailRemote viewer can see your screen and control your Mac while it runs.** They do not need a Pulsar account, a passkey or access to a shared chat. This includes people who discover the address or use a saved link. Closing the browser does not stop the host.

Private access is the default. If Pulsar cannot verify phone-only access, it blocks launch unless you explicitly allow tailnet sessions on this Mac. That option keeps your existing Tailscale rules. Pulsar still prefers private access when available. A private session stops if its restriction fails. It never switches to wider access while running.

## Set up the Mac

1. Run `pulsar setup --desktop` in a local terminal. Select the phone by name and address. Pulsar can install the separate [TailRemote 2.0.0 release](https://github.com/LewisOrton/tailremote/releases/tag/v2.0.0) or check an existing copy. Quit any running copy first. The installer checks the pinned download hash, Developer ID and Gatekeeper assessment.
2. For phone-only access, review the printed policy fragment with the tailnet administrator. Preserve unrelated grants and tests. Remove every overlapping allow for this Mac on TCP 7443 before merging the phone grant. The [Tailscale policy tests](https://tailscale.com/docs/reference/syntax/policy-file) check the current peers. A deny test does not block traffic. Pulsar checks the incoming packet filter again before launch. To use your existing broader rules, allow tailnet sessions during setup. On an enrolled Mac, select **Change who can connect to the desktop**.
3. Keep Direct Network, remote unlock and automatic login launch off. In **System Settings → Privacy & Security**, add TailRemote to **Screen & System Audio Recording** and **Accessibility**. The first permission lets the app capture the screen. The second lets it send input. Keep the Mac unlocked.
4. On the phone, open **Settings → Machines** or **Chat → More → Open desktop**. Pulsar checks the Mac when you return to this page and retries while the Mac is locked or unreachable. Select **Open desktop** for private access or **Start tailnet session** for wider access. Read the warning and confirm with your passkey. Tap **Open TailRemote**. The status row shows the number of connections and time left. Reopening the viewer does not extend the session. Test a live frame and a harmless click, then return to Pulsar and tap **Stop desktop**. Check that the viewer disconnects. A working link alone does not verify that other devices are blocked.
5. Run `pulsar doctor` to check the Mac. Run `pulsar setup --desktop` again to turn off management or change the phone. Uninstalling Pulsar leaves the separate application and administrator policy in place.

## Access boundary

TailRemote handles the screen, audio, pointer, keyboard, clipboard and file transfer. Anyone with control can use the apps in your logged-in account. Pulsar uses a new passkey challenge to start the host. While it runs, any device that Tailscale permits can reopen a saved link without another Pulsar check. Pulsar checks for lock, device changes and expiry and requests shutdown after 15 minutes. Safety checks run periodically. Stop the host before changing network access.

The browser opens the TailRemote viewer separately. Pulsar records desktop decisions and host identity, without viewer contents or keystrokes. TailRemote has its own settings and diagnostics. If Pulsar cannot confirm shutdown, quit TailRemote locally and check Tailscale Serve for a remaining route on port 7443.
