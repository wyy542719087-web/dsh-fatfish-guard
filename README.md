# Fatfish Guard · 肥鱼魔王护

English · [简体中文](README.zh-CN.md)　|　Windows · DeepSeek Harness Web · MIT · Neil

**Go ahead and tinker. The fish remembers your last switch.**

Did your agent enable a plugin and leave you with a DeepSeek Harness (DSH) that won't start? Fatfish Guard is a community plugin for **DSH Creator mode**. It records supported activation changes made through the agent's plugin manager, asks for a second decision on specific risks, and gives you an **offline undo** even when DSH won't open.

[Download for Windows](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/latest) · [Source code](https://github.com/wyy542719087-web/dsh-fatfish-guard)

![Sample rescue window showing the last plugin, timestamp and scope of undo.](docs/images/rescue-en.png)

## Meet your fish

1. Download the file ending in **Windows.zip** from Releases. Extract the whole archive to a local folder you plan to keep.
2. Double-click **DSH won’t open – Click me**. With no saved changes, choose **Try a demo** for a practice run with a pretend plugin. The demo leaves your settings alone. If you already have a restore point, you can simply close the window.
3. In DSH, choose **Plugins → Add plugin → Install a third-party plugin**. Paste the full path to the extracted **plugin** folder. It should contain `package.json` directly. Install, enable and restart DSH as prompted. Keep that folder in place.
4. Ask your agent, **“Please run guardian_status in English. What was my last saved change?”** Starting with zero entries is normal. Changes from before installation cannot be reconstructed.

Make a shortcut to **DSH won’t open – Click me** somewhere easy to find. Both launchers run the same app. Use the top right button to switch languages. If you installed the plugin from Git, download the Windows release separately for its rescue app.

## When DSH won't open

**Stop the DSH service first.** Closing a browser tab alone is not enough. If you used a launcher, stop the instance there. If you launched it in a dedicated window, end that DSH session. Leave other processes alone.

Double-click **DSH won’t open – Click me**. If prompted, choose the right DSH profile. Check the plugin and time. Select **Review undo**, read the impact and choose **DSH is stopped. Undo**. When you see **Settings restored**, reopen DSH to see if it starts.

- Undoing a disable can start that plugin again. **Undoing a rescue can bring back the crash.**
- With no matching record, a changed configuration, a running host or an ambiguous edit, keep the current files. Avoid deleting the history or overwriting newer changes.
- Recovery only restores activation settings. Code, package versions, installed dependencies, script permissions, chats and work files stay put. It cannot repair a broken launcher, a damaged DSH installation or a failed disk migration.

## When will I hear from it?

| What the agent requests | What the fish does |
| --- | --- |
| Listing plugins or flipping an ordinary switch | No extra model call. Only real changes leave a record. DSH still applies its own permissions. |
| Installing and enabling a bundle | Saves the activation list. A verified single switch can be undone. The installed files remain. |
| Removing a bundle, bypassing a version check, allowing install scripts or disabling a listed critical component | Asks the session model to explain the risk, shows the target and a safer option, and waits for explicit confirmation. A failed explanation, timeout or cancellation stops the request. |

Install scripts may retain **lasting permission**. Removal and version exemptions cannot be undone here. The plugin watches local agent calls to `plugin_manager`, including calls from other modes that use the same tool. Manual changes in the plugin panel, shell commands, direct file edits and other tools are outside its scope. It cannot isolate hostile code or diagnose the cause of a plugin conflict.

## Space, privacy and cost

- Each profile keeps up to **five** completed records. Only the latest step can be undone. The journal is capped at **4 MiB**, with up to **8 MiB** for both journal copies during normal replacement, plus small recovery files. There is no full DSH backup.
- Records under `%LOCALAPPDATA%\DSH-Guardian` may contain a small, unencrypted profile patch. Oversized patches, links and common secret patterns can stop a change. Detection is imperfect. Keep history, private configuration and keys out of public reports. Rescue files survive uninstall.
- Risk explanations use the active DSH model and may incur charges. This extra request contains a fixed risk description. Fatfish does not attach chat history, local paths or configuration text to it. Cards and tool results still follow DSH's session rules. **Offline rescue needs no model or API key.**

## Optional plugin index

Prefer Discover? With [custom plugin indexes](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md) enabled, add the [author's single-plugin index](https://raw.githubusercontent.com/wyy542719087-web/dsh-fatfish-guard/main/market/index.json) in DSH. Search for **Fatfish Guard**. The index points to one Git commit. The Windows app ships in the release ZIP. This community index is optional and does not imply an official listing.

## Compatibility

Tested on Windows with Node.js 24.22.3 and DSH Web 0.3.0-rc.4. Keep the original DSH Node.js runtime available. Node.js 24.2 or newer is required. The rescue window uses Windows .NET Framework 4.x. **The executables are unsigned.** Windows may show an unknown publisher. Check the source and SHA-256 published with the release, or build from source. Electron desktop is unsupported. Try other DSH versions in a throwaway profile first.

The package keeps its original name `@local/dsh-guardian` for 0.1.0 compatibility. Older records can only check the target file. Cancel if related settings changed. An independent community project by Neil, unaffiliated with DeepSeek.
