# How sharing works

## Boards stay on your device

Your boards are stored in your browser. Unless you share a board, it never leaves your device. Tafel has no accounts, no ads, no analytics and no trackers, and it loads nothing from other sites.

## A link and a password

**Share** creates a link, protected by a password. Everyone with both can view and change the board, together and live. Send the two separately, so that someone who sees one does not have both.

The password is the only secret that protects a shared board. Tafel suggests one: four words that your browser picks at random from a list of about 7,776, in lower case with hyphens between them. That makes 3.7 × 10¹⁵ possible passwords. Someone who took the encrypted board from the server and tried to guess the password would need, on average, about 3,900 years with one fast graphics card, or about 4 years with a thousand, and each board is a separate job. That is an estimate, not a measurement.

You can type a password of your own instead. Tafel requires at least 12 characters, but cannot tell how easy it is to guess: a password people make up is usually far weaker than four random words.

Tafel shows the password once, right after sharing. Your browser keeps only the key derived from it, never the password itself.

## Encrypted before it leaves

Before a shared board leaves your browser, your browser encrypts it with the password. The server only stores and passes on the encrypted board. It never learns the password, so it cannot read the board. Only browsers that know the password can.

For those who want the details: the encryption is AES-256-GCM, with a key derived from the password by PBKDF2-SHA256 with 600,000 iterations.

Because the server never has the password, **nobody can recover a lost password**: not you, not the people who run the server.

## What the server can see

The server sees:

- the board's id, which is part of the link;
- the size and timing of changes;
- the IP addresses of the browsers that connect.

It cannot see the content, the board's name or anyone's display name.

It also cannot change what is on a board or add to it: browsers reject anything that was not encrypted with the password. What it can do is hold changes back or pass on old ones again. So a server that is not run honestly could show you a board that lacks someone's latest changes, or show someone as present who has left.

## What stays unencrypted

The copies of boards in your browser are not encrypted. Anyone who uses the same browser on the same device can open them. On a shared computer, delete your boards when you are done (**Boards** › **Delete board…**).

## Pictures you add

Images you add are re-encoded before they go on the board. This removes hidden metadata, such as the place where a photo was taken. Tafel stores images only as PNG or JPEG, inside the board itself, and never loads pictures from other sites.

## Boards an AI assistant prepares

If the server allows it, an [AI assistant can prepare a board](/build/with-an-assistant). Such a draft is not protected like a shared board: the server sees its content while the assistant writes it, the assistant's provider sees it too, and anyone with the assistant's link can open it until it expires. Once you press **Share**, the shared board is protected by your password like any other.

## Protection against guessing

After 10 wrong passwords for one board within 10 minutes, the address they came from has to wait 10 minutes before it can try that board again. Other boards stay open to it, so one person's typing mistakes do not lock a whole room out.
