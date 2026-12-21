# Tabicorn privacy policy

*Effective December 21, 2026*

Tabicorn is a browser game. It has no servers, no accounts, no analytics and no ads, and it never sends anything over the network.

## What Tabicorn looks at
When a character is due to spawn, Tabicorn checks the page you're on, inside your browser, to decide where and who shows up:
- the page's address (to skip sites you've blocked, and because some characters hang out on certain sites)
- simple signals about the page: whether it's dark, a "page not found" page or a paywall
- whether you're typing, in fullscreen or in a dialog (so it never interrupts you)

This is used only in the moment to pick a spawn. It isn't recorded, and it never leaves your browser.

## What Tabicorn stores
Your game progress is stored only on your device, in Chrome's extension storage (`chrome.storage.local`): characters you've signed, coins, items, level, settings, any sites you choose to block, and which hidden characters you've found. No browsing history is stored.

## What Tabicorn shares
Nothing. Tabicorn makes no network requests, so no data is transmitted, sold or shared with anyone, including the developer.

## Backups
In Settings you can download a backup of your progress as a file. That file is created on your device and goes wherever you save it. Tabicorn never uploads it.

## Deleting your data
Removing the extension deletes all of its stored data. You can also reset progress from Chrome's extension settings.

## Permissions
- **storage:** saves your progress on your device.
- **scripting:** draws characters and the catch screen on the page you're viewing.
- **activeTab:** when you open the popup, lets it see which site you're on so it can offer "Play on this site". Nothing is read until you open it.
- **Site access (optional):** lets characters appear on the sites you choose: a few starter sites, single sites you add, or everywhere. You can change it anytime in Settings or in Chrome's extension settings.

## Contact
Questions: open an issue at github.com/sxri56/tabicorn/issues.
