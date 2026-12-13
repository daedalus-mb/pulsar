# Control a Mac from Pulsar

Desktop control is off by default. The first supported setup is one Apple silicon Mac, the Tailscale macOS app and one personal phone. A shared chat gives no desktop rights. Team sessions, tagged devices and remote unlock are unavailable.

## Set up the Mac

1. Run `pulsar setup --desktop` in a local terminal. Select the phone by name and address. Pulsar can install the separate [TailRemote 2.0.0 release](https://github.com/LewisOrton/tailremote/releases/tag/v2.0.0) or check an existing copy. Quit any running copy first. The installer checks the pinned download hash, Developer ID and Gatekeeper assessment.
2. Review the printed policy fragment with the tailnet administrator. Preserve unrelated grants and tests. Remove every overlapping allow for this Mac on TCP 7443 before merging the phone grant. The [Tailscale policy tests](https://tailscale.com/docs/reference/syntax/policy-file) check the current peers. A deny test does not block traffic. Pulsar checks the incoming packet filter again before launch. If this check fails, the desktop stays unavailable.
3. Keep Direct Network, remote unlock and automatic login launch off. In **System Settings → Privacy & Security**, add TailRemote to **Screen & System Audio Recording** and **Accessibility**. The first permission lets the app capture the screen. The second lets it send input. Keep the Mac unlocked.
4. On the phone, open **Settings → Machines** or **Chat → More → Open desktop**. Select **Check again**, then **Open desktop** and confirm with your passkey. Follow the TailRemote link. Test a live frame and a harmless click, then return to Pulsar and tap **Stop desktop**. Check that the viewer disconnects. A working link alone does not verify that other devices are blocked.
5. Run `pulsar doctor` to check the Mac. Run `pulsar setup --desktop` again to turn off management or change the phone. Uninstalling Pulsar leaves the separate application and administrator policy in place.

## Access boundary

TailRemote handles the screen, audio, pointer, keyboard, clipboard and file transfer. Anyone with control can use the apps in your logged-in account. Pulsar uses a new passkey challenge to start the host. While it runs, the selected phone can reopen a saved link without another Pulsar check. Pulsar checks for lock, device changes and expiry and requests shutdown after 15 minutes. Safety checks run periodically. Stop the host before changing network access.

The browser opens the TailRemote viewer separately. Pulsar records desktop decisions and host identity, without viewer contents or keystrokes. TailRemote has its own settings and diagnostics. If Pulsar cannot confirm shutdown, quit TailRemote locally and check Tailscale Serve for a remaining route on port 7443.
