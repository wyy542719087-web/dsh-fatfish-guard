# Fatfish Guard · 肥鱼魔王护

English | [简体中文](README.zh-CN.md) · [Windows download](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2) · [Changelog](https://github.com/wyy542719087-web/dsh-fatfish-guard/blob/main/CHANGELOG.md) · [Report a problem](https://github.com/wyy542719087-web/dsh-fatfish-guard/issues/new/choose)

Fatfish Guard adds offline undo for plugin switches in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web on Windows.

When your agent enables or disables a plugin in Creator mode, Fatfish Guard saves the previous setting. If DSH fails to start, open **DSH won’t open – Click me** to review and undo the last change offline.

> Install and enable Fatfish Guard before making changes. It records agent calls to `plugin_manager`. Changes made in the plugin panel, from the command line or by editing files directly aren’t recorded.

![The recovery window shows the most recent change](docs/images/rescue-en.png)

In this example the agent enabled `mini-counter`. Confirming the undo disables `mini-counter` and leaves the plugin installed.

## Install

1. Download [Fatfish-Guard-0.2.2-Windows.zip](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/download/v0.2.2/Fatfish-Guard-0.2.2-Windows.zip). Extract it to a folder you’ll keep in place.
2. Open the **plugin** subfolder. You should see `package.json`. Copy the folder path from the File Explorer address bar.
3. In DSH, open **Plugins → Add plugin → Install a third-party plugin**. Paste the path, install, enable and restart as prompted.

### Verify the installation

After restarting DSH, try this in chat.

> Run guardian_status in English. Which version of Fatfish Guard is loaded, and what was the last plugin change?

Look for `Fatfish Guard v0.2.2` in the reply. A fresh installation has zero records.

With an empty history, open **DSH won’t open – Click me** and choose **Try a demo**. The demo uses a sample plugin and leaves your settings unchanged.

## Recover offline

1. Stop DSH in the launcher or close the server window. Closing the browser tab leaves the service running.
2. Open **DSH won’t open – Click me** in the extracted folder. If you have multiple DSH profiles, select one at the top of the window.
3. Check the plugin and timestamp. Choose **Review undo**. Check whether the plugin will be enabled or disabled, then choose **Confirm undo**.
4. When the window shows **Plugin settings restored**, start DSH again.

Each profile keeps five records at most. **Only the last change can be undone.** If the agent enabled A and then B, undo disables B. A second undo enables B again. A stays enabled throughout.

| Message | What to do |
| --- | --- |
| No changes to undo | Check the selected profile and whether the agent used the plugin manager. |
| DSH is running | Stop the service for this profile, then choose **Check again**. |
| Undo unavailable | Check the reason shown in the window. Later edits may have changed the configuration. Keep the current files to avoid losing those edits. |
| Node.js not found | Check that the Node.js runtime DSH used is still in its original location. |

## Confirmation prompts

Fatfish Guard asks your model to explain the impact before the agent removes a plugin, skips a version check, grants permission to run install scripts or disables a listed critical component. Cancelling, a timeout or a missing explanation stops the operation. DSH still checks permissions after you confirm.

Undo restores plugin settings only. Chats and project files stay in place. It cannot reinstall removed plugins, restore versions or dependencies, repair a launcher or reverse a file migration. Permission to run install scripts can persist after you disable a plugin.

## Update or uninstall

Uninstall Fatfish Guard under **Plugins → Installed** and restart if prompted. To update, extract the new ZIP to a separate folder and repeat the install steps.

Local history stays on this computer after removal. Changing the plugin list may make earlier records unusable. **If DSH won’t start, try recovery before updating.**

## Storage and model use

- Records live in `%LOCALAPPDATA%\DSH-Guardian`. Each profile’s journal is limited to 4 MiB. During replacement the two copies can use up to 8 MiB total, plus small recovery files.
- Records may contain unencrypted configuration data. Secret detection can miss values. Keep settings, history, keys and full logs out of public reports.
- Routine switches require no extra model call. A risk explanation may incur charges. The extra request includes a predefined description of the risk and excludes chats, paths and configuration text. Offline recovery needs no API key.

## Install from a plugin index

Skip this section if you installed from a local folder.

Enable **Custom plugin indexes** under **Plugins → Experimental plugins**. Open **Discover → Add index source** and paste this URL.

`https://raw.githubusercontent.com/wyy542719087-web/dsh-fatfish-guard/main/market/index.json`

Search for **Fatfish Guard**. Neil maintains this index. It installs a specific Git commit. Download the [Windows ZIP](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2) separately for the rescue app.

### Install from Git (optional)

For DSH Web on Windows, this command installs the plugin only. Get the unsigned recovery app from the [Windows ZIP](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2). Skip this command if you already installed the plugin from the ZIP.

```sh
dsh plugin --profile web add git+https://github.com/wyy542719087-web/dsh-fatfish-guard.git#62c25516c6574190129522d31bcadeec77b8c983
```

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

## Compatibility

- Tested on Windows 11 with Node.js 24.22.3 and DSH Web 0.3.0-rc.4, 0.3.0-rc.5, 0.4.0-rc.1 and 0.4.0-rc.2. Electron desktop is unsupported.
- Keep the Node.js runtime used by DSH. The rescue app requires Node.js 24.2 or later and .NET Framework 4.x. Both language launchers are unsigned. Windows may display an unknown publisher warning. [SHA-256 checksum](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/download/v0.2.2/SHA256SUMS.txt)

Neil · [MIT](https://github.com/wyy542719087-web/dsh-fatfish-guard/blob/main/LICENSE) · An independent community plugin, unaffiliated with DeepSeek.

The AI-generated illustration draws on the DeepSeek whale-girl designs by 上善无形 and ZipZipPipe and the escort teams in the Delta Force player community.
