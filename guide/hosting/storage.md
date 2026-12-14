# Storage and deletion

The relay stores each shared board, encrypted, as two files in `DATA_DIR`. It has no names, titles or content: only what the browsers send, which it cannot read.

## Inactive boards are deleted

The relay deletes shared boards that nobody has changed for 7 days. Set `MAX_AGE_DAYS` to change the period. Tafel shows it to everyone under **What is Tafel?**.

- The relay checks every hour, first an hour after it starts.
- Opening or viewing a board is not a change, but a board is never deleted while someone has it open.
- People on a board see a warning with the date during its last two days, or during the second half of a shorter period.
- Each deletion is logged.

## The trash

A removed board is not gone at once. Its two files move to `DATA_DIR/trash/` and are deleted for good 7 days later; set `TRASH_DAYS` to change that. Meanwhile its link answers as if the board did not exist. To bring one back, see [Look after the server](./maintenance).

- Sharing a new board under an id that is in the trash deletes the trashed copy.
- If you must be able to say that data is deleted after `MAX_AGE_DAYS`, set `TRASH_DAYS=0`.

## What people on the board see

Removing a board takes it off the server only. Participants keep their local copy and are told in a red bar that the board is no longer on the server. Any of them can put it back under a new link and password with **Share again**.

## When the disk gets full

When the disk holding `DATA_DIR` has less free space than `MIN_FREE_BYTES` (1 GB by default), the relay stores no more changes and creates no boards, and says so in its log. People can still open their boards and are told the server is full; their changes stay in their browsers until there is room again.
