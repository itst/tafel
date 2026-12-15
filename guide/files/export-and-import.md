# Export and import

## Export

**Boards** › **Export this board** saves the whole board as a file:

| Format | What it is for |
| --- | --- |
| **JSON (Tafel board)** | A copy you can import again, on any device. The file ends in `.tafel.json`. |
| **SVG image** | A vector image: sharp at any size, for documents and slides. |
| **PNG image** | An image to send around or put on a website. |
| **PDF** | One page the size of the board, to send or print. |

Good to know:

- Exports are made in your browser. They work offline, and nothing is sent anywhere.
- PNG and PDF are drawn at twice the board's size, or less for very large boards. The PDF holds a picture of the board, so its text cannot be selected.
- SVG, PNG and PDF show the newest vote result you have not hidden. JSON files carry no vote results.
- Participants' exports leave out frames that a moderator has hidden.
- If an image export fails, for example because the board is very large, try **SVG image**.

## Import

**Boards** › **Import board…** opens a file as a new board. You can pick several files at once.

Tafel imports:

- **Tafel boards** (`.tafel.json`), exported from any Tafel;
- **Conceptboard boards**, from the JSON file Conceptboard offers as a board download. Tafel converts what it can into its own notes, text, shapes, lines and pictures. Items turned in Conceptboard arrive upright.

Everything in an imported file is checked, like anything that comes from someone else. Items Tafel cannot use are left out, and it says how many. A file larger than a board can hold (5,000 items or 50 MB) is not imported.

## When Tafel has moved

If your server has a new address, the old one shows a notice. Your boards do not move by themselves, because browsers keep them separately for each address:

1. At the old address, choose **Export all boards** in the notice. You get one file with every board.
2. Open the new address and choose **Boards** › **Import board…**, then the file. Each board comes back as a board of its own.

Shared boards in the file arrive as your own unshared copies. To keep working on a shared board with others, open its link at the new address and join with the password.
