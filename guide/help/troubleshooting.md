# Troubleshooting

## The red bar at the bottom

The dot next to the **Share** button is green while a shared board is live. When it is not for more than a few seconds, a red bar at the bottom says why. Here is what each message means.

### No connection to the server

Your device cannot reach the server: the network is down, or the server is. Keep working. Your changes are kept in this browser and sent when the connection returns.

### The server has no room for more changes right now

The server's disk is nearly full. Your changes are kept in this browser and sent once there is room. Export the board to be safe, and tell whoever runs the server.

### The server cannot take a new board right now

You tried to share a board while the server is full. Try again later, or export the board and send the file.

### The server makes your network wait after too many wrong passwords

Someone on your network typed a wrong password too often for this board. Your changes are kept and sent once the server lets your network back in, after 10 minutes.

### This board is no longer on the server

The board was deleted from the server: after a time without changes, by whoever runs the server, or because someone shared it again with a new password. Your changes stay in this browser only. Ask for the new link and password, or use **Share again** to put the board back under a new link and password yourself. Export it to keep a copy.

### The server no longer accepts this board's password

The server turns away the password this browser has for the board. Your changes stay in this browser only. Ask whoever invited you for the current link and password, or use **Share again** to put the board back under a new link and password yourself. Export it to keep a copy.

## Joining a board

### Wrong password

Check the password for typing mistakes, upper and lower case, and spaces at the start or end. If you copied it, copy it again.

### Too many wrong passwords from your network

After 10 wrong passwords for one board within 10 minutes, your network has to wait 10 minutes before it can try that board again. Other boards are not affected.

### This board does not exist on the server

The link is wrong, or the board was deleted from the server. Ask for a new link.

## Sharing a board

### Sharing needs an HTTPS address

Tafel can encrypt boards only on pages opened via `https://`. Open Tafel via `https://` instead of `http://`. Whoever runs the server needs to set up HTTPS; see [What you need](/hosting/requirements).

### The password needs at least 12 characters

The password is the only thing that protects a shared board. Choose a longer one.

### The server rejected the access token

Your server requires a **Server access token** to share boards, and the one you entered is wrong or was withdrawn. Ask whoever runs the server.

## Other things

### Tafel was updated

A bar offers **Reload** when a new version of Tafel is on the server. Reloading is safe: your boards and changes are kept.

### My boards are gone

Boards are stored in your browser. They are not there in another browser, on another device, in a private window, or in the Home Screen app on iPad and iPhone, which keeps boards separate from Safari. Browsers may also clear stored data; see [Keep your own copy](/privacy/deletion#keep-your-own-copy). Export boards you want to keep.

### This board will be deleted from the server on …

The board has not been changed for a while and will be deleted from the server on that date. Any change keeps it on the server. Export it to keep a copy; see [When a shared board is deleted](/privacy/deletion).
