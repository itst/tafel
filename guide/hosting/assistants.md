# Boards from AI assistants

Your server can let AI assistants prepare boards: people ask their assistant for a board and get a link that opens it in Tafel. [With an AI assistant](/build/with-an-assistant) shows how that looks for them. Assistants connect over MCP, the Model Context Protocol, which Claude, ChatGPT and many others support.

This is off until you switch it on. Tafel itself calls no AI service, and nothing more needs to be installed.

## Switch it on

Add these two lines to `/etc/tafel.env` and restart the relay:

```sh
PUBLIC_URL=https://example.com/tafel/
MCP=on
```

`PUBLIC_URL` is the address at which people open Tafel. The links that assistants hand out begin with it. Use an `https://` address, since browsers open these boards only over HTTPS, as they do shared ones.

Assistants connect to the same address plus `mcp`: `https://example.com/tafel/mcp`. To try it, connect one and ask it for a small board.

If several domains lead to your server, assistants can connect at each of them. The links always begin with `PUBLIC_URL`, because browsers keep boards separately for each domain.

## Who can use it

Everyone who can reach the server, without signing in. Creating a draft needs no create token; **Share** still asks for it, if you have set one.

- Assistants in the browser, such as Claude and ChatGPT, connect from their provider's computers. Your server must be reachable from the internet for them.
- Assistants on a person's own computer, such as Claude Code, connect from there. They also reach a server inside your company network.

If a password or single sign-on protects the server, see [Restrict who reaches the server](./restrict-access).

## What is stored

Each board an assistant prepares is a draft: one encrypted file in `DATA_DIR/drafts/`. Its key is only in the link. The relay deletes a draft 24 hours after its last change, at once and not into the trash.

While an assistant creates, reads or changes a draft, the relay handles its content and key in memory. This differs from shared boards, whose content and password the relay never sees. The log says that a draft was created, but not its content, id or key. Mention drafts in your privacy policy if you have one.

## Limits

These are for the whole server, since assistants send many people's requests from the same few addresses:

| | Limit |
| --- | --- |
| Items in one draft | 1,000 |
| Size of one draft | 256 KB |
| Drafts stored at the same time | 1,000 |
| New drafts per hour | 300 |

When less than `MIN_FREE_BYTES` is free, no drafts are stored. Someone can use up these limits on purpose. That blocks new drafts for a while, never anyone's boards.

## Switch it off

Remove `MCP=on` and restart the relay. It deletes all drafts as it starts, and `/mcp` no longer exists. Boards that people have opened or shared stay as they are.
