# Pictures and drawing

## Add pictures

There are three ways:

- **Insert image** in the tools, to pick one or more files on your device;
- **paste** an image you copied (Ctrl/⌘ V, or **Paste** at the bottom of the tools on touch screens);
- **drop** image files onto the board.

Tafel takes PNG, JPEG, GIF, WebP, AVIF and SVG images. SVG files can become icons you can recolor; see [Shapes and icons](/build/shapes-and-icons#icons-from-svg-files).

### What happens to a picture

Every picture is re-encoded before it goes on the board:

- It is made at most 2048 pixels wide or tall.
- Hidden metadata is removed, such as the place where a photo was taken.
- Photos (JPEG, WebP, AVIF) become JPEG. Other pictures become PNG, or JPEG if a PNG would be too large. Animated GIFs become still pictures.

A file may be up to 25 MB, so photos straight from a phone work. After re-encoding, it must be smaller than 4 MB, which photos are.

### Pictures that cannot be added

- **HEIC photos**, the default on many iPhones, cannot be added. Save photos as JPEG instead: in the camera settings, turn off high-efficiency or HEIF pictures.
- Files that are not pictures, or that are damaged, are left out, and Tafel says which.

## Draw by hand

Pick **Pen** (P) and draw on the board with the mouse, a finger or a stylus.

With a stylus such as an Apple Pencil or S Pen, the pen draws while your finger moves the board, and a hand resting on the screen is ignored.

Drawings are items like everything else: select them to move, recolor, group or delete them.
