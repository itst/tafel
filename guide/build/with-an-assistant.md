# With an AI assistant

An AI assistant such as Claude or ChatGPT can prepare a board for you. You say what you need, the assistant designs it and gives you a link that opens the finished board in Tafel. From there it is a board like any other.

This works with a Tafel server whose operator has [switched it on](/hosting/assistants).

## Connect your assistant

The assistant needs one address: that of your Tafel server, followed by `mcp`. If you open Tafel at `https://example.com/tafel/`, it is

```
https://example.com/tafel/mcp
```

- **Claude or ChatGPT in the browser:** open the settings, look for **Connectors** (some assistants say apps or MCP servers), add your own and enter the address. No sign-in is needed. Depending on your plan, this may not be offered.
- **Claude Code:** run this once in a terminal:

  ```sh
  claude mcp add --transport http tafel https://example.com/tafel/mcp
  ```

Other assistants that support MCP over HTTP need only the address, too.

## Ask for a board

Say what the board is for, who will use it and how it should look. For example:

> Prepare a sailboat retrospective in Tafel for my team of six. Theme it in shades of blue and green.

> Prepare the checkout flow in this repository as a Tafel board. Include what happens when a payment fails.

The second one needs an assistant that can read your files, such as a coding assistant. It reads them itself and sends Tafel only the finished board.

## Open it

Open the link from the assistant. The board appears in your browser, and a line at the bottom reminds you that it is only there.

Check the board before you use it. The assistant knows the rules for a tidy board, but it cannot see the result, and it can get facts wrong.

## Ask for changes

Keep talking to the assistant: "Make it greener", or "Add the refund path". It changes its draft, and the link stays the same. Open the link again to see the new version:

- If you have not changed your board, the new version replaces it.
- If you have changed or shared it, yours stays, and the new version opens as a second board.

The assistant does not see what you change in Tafel. Once you have started working on the board yourself, it is easiest to go on there.

## Invite others

Press **Share** and keep the suggested password or choose your own, as with every board. See [Share and invite](/workshop/share).

Do not send participants the assistant's link. Everyone who opens it gets their own separate copy, and nobody sees what the others write.

## What others can see

- **The assistant's provider** sees everything you tell the assistant, the board it writes, and the link.
- **The Tafel server** sees the board and its key while the assistant creates, reads or changes it. It stores the board only encrypted, without the key.
- **Anyone with the link** can open and change the draft until it expires. Tafel removes the key from the address bar at once, but your browser's history can keep the complete link. Keep that in mind on a shared computer.
- **After you press Share**, the shared board is protected by your password like any other. Neither the assistant nor the server can read what is written there, and the assistant's link does not lead to it.

A board about your source code or other internal matters can be confidential. Have it prepared on your own organization's server, with an assistant your organization allows.

## Limits

- A draft expires 24 hours after the last change. A board you have opened stays in your browser.
- A draft holds at most 1,000 items and 256 KB of data, and no photos. Add those in Tafel.
- The server takes a limited number of drafts. If it has no room, the assistant says so; try again later.
