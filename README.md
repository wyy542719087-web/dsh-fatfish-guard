# Fatfish Guard · 肥鱼魔王护

English · [简体中文](README.zh-CN.md)　|　v0.2.2 · Windows · DeepSeek Harness Web · MIT · Neil

Fatfish Guard is a community plugin for DeepSeek Harness (DSH) Creator mode. It records plugin switches your agent changes through the plugin manager. **If DSH stops opening after a change, you can undo the last switch offline in a separate window.** Recording starts when you enable Fatfish Guard.

[Download for Windows](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2) · [Source code](https://github.com/wyy542719087-web/dsh-fatfish-guard) · [Report a problem](https://github.com/wyy542719087-web/dsh-fatfish-guard/issues/new/choose)

![Offline rescue window showing the plugin, time and scope of undo](docs/images/rescue-en.png)

## If DSH won't start

1. Stop the DSH service in the launcher or close its dedicated server window. The service can keep running after you close the browser tab.
2. Double-click **DSH won’t open – Click me** in the extracted folder. If you have multiple DSH profiles, select the right one at the top of the window.
3. Check the plugin name and time. Select **Review undo**, check what will change, then choose **Confirm undo**. Choose **Cancel** to keep your current settings.
4. When you see **Plugin settings restored**, reopen DSH to check that it starts.

**Only the latest record is eligible for undo.** Undoing a disable may let the plugin run again. If the last action was a restore, undoing it can bring back the original problem. If the record no longer matches, related settings changed or the extent of the change is unclear, keep the current files.

## Install

1. Download **Fatfish-Guard-0.2.2-Windows.zip** from Releases. Extract the whole archive to a local folder you can find again. Keep it in place. The automatic GitHub source archives lack the rescue app.
2. Open the extracted **plugin** folder. You should see `package.json` inside. Click the File Explorer address bar and copy the full path.
3. In DSH, select **Plugins → Add plugin → Install a third-party plugin**. Paste the path, install, enable and restart DSH as prompted.
4. Send the message below to DSH. Look for **Fatfish Guard v0.2.2** in the reply. A first installation starts with zero records.

> Run guardian_status in English. Tell me the Fatfish Guard version, how many records I have and whether I can undo the latest change. Leave my settings alone.

If you have no records, double-click **DSH won’t open – Click me** and choose **Try a demo**. The demo uses sample data and leaves your settings unchanged. Both launchers open the same app. You can switch languages in the window.

## Update or uninstall

If DSH already fails to start, try recovery with your current app first. Removing or reinstalling a plugin changes the activation list and may prevent undoing an earlier change.

In **Plugins → Installed**, find **Fatfish Guard**, select **Uninstall** and restart if prompted. To update, extract the new ZIP to a separate folder, follow the install steps above and check the version before putting the old copy away. Your recovery files and history stay on this computer after removal.

## What gets recorded

| Agent action | How Fatfish Guard handles it |
| --- | --- |
| List plugins or change an ordinary switch | No extra model call. Only actual changes leave a record. DSH still applies its own permissions. |
| Install and enable a bundle | Saves the activation list. You can undo a verified single switch. The installed files remain. |
| Remove a bundle, bypass a version check, allow install scripts or disable a listed critical component | The current model explains the risk. A prompt shows the target and an alternative, then asks for confirmation. Cancellation, a timeout or a failed explanation stops the request. |

Coverage applies to supported local agent calls to `plugin_manager` in any mode. Manual changes in the plugin panel, shell commands and direct file edits are outside its scope.

Recovery restores activation settings only. Chats and work files stay in place. It cannot reinstall removed plugins, roll back code or dependencies, revoke version exemptions or script permissions, repair a launcher or reverse a file migration. **Install script permissions may persist.** Fatfish Guard cannot isolate malicious code or diagnose conflicts.

## Storage, privacy and cost

- Each profile keeps up to **five** completed records. The journal is capped at **4 MiB**. During normal replacement the two copies together use up to **8 MiB**, plus small recovery files.
- Records in `%LOCALAPPDATA%\DSH-Guardian` may contain an unencrypted profile patch. Oversized patches, file links and common secret patterns can stop a change. Detection may miss sensitive data. Keep records, configuration and keys private. Rescue files remain after uninstall.
- Risk explanations use your current DSH model and may incur charges. The extra request contains only a fixed risk description. It excludes chats, paths and configuration text. Prompts and tool results still follow DSH session rules. Offline recovery requires no model or API key.

## Optional index

Skip this for a local folder install. To search in DSH, enable **Custom plugin indexes** under **Plugins → Experimental plugins**. Choose **Discover → Add index source** and paste this address.

`https://raw.githubusercontent.com/wyy542719087-web/dsh-fatfish-guard/main/market/index.json`

Neil maintains this single-plugin index. Search for **Fatfish Guard** in Discover or ask your agent to find it with `plugin_market`. The index installs a specific Git commit. Download the Windows ZIP separately for the rescue app. [DSH plugin index guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

## Compatibility

Tested on Windows 11 with Node.js 24.22.3 and DSH Web **0.3.0-rc.4, 0.3.0-rc.5, 0.4.0-rc.1 and 0.4.0-rc.2**. Electron desktop is unsupported. Test other DSH versions in a separate profile first.

Keep the Node.js runtime required by your DSH version available. The standalone rescue app needs Node.js 24.2 or later and Windows .NET Framework 4.x.

**The rescue executables are unsigned.** Windows may show an unknown publisher. Verify the download source and SHA-256 checksum or build from source.

The package retains the name `@local/dsh-guardian` for compatibility with 0.1.0 records. Older records can check only the target file. Cancel if other related settings changed. An independent project maintained by Neil, unaffiliated with DeepSeek.

The AI-generated illustration draws on the DeepSeek whale-girl designs by 上善无形 and ZipZipPipe and the escort teams in the Delta Force player community.
