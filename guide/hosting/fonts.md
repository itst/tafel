# Your own fonts

Tafel's **Font** menu offers Standard, Serif, Handwriting and Mono. You can add more, such as your company font. Everyone who opens Tafel from your server then finds them in the menu and sees them on every device, without installing anything.

Handwriting needs no setup: the server brings a font for it along, Kalam, under the SIL Open Font License. It covers Western and Central European languages; other letters appear in a font of the device.

## Add a font

Make a folder for your fonts, with one folder in it for each font. The name of that folder is the name in the menu:

```
/etc/tafel/fonts/
  Company Sans/
    regular.woff2
    bold.woff2
    italic.woff2
    bold-italic.woff2
  Our Handwriting/
    regular.woff2
```

- Only `regular` is required. For a missing style, browsers slant or thicken the letters themselves, which looks less good.
- The formats are `.woff2`, `.woff`, `.ttf` and `.otf`. WOFF2 is the smallest and loads fastest.
- A font cannot be called Standard, Serif, Handwriting or Mono, since Tafel has these already. Any other folder name works.
- Use the font's real name. Where your server's fonts are missing, Tafel looks for an installed font of that name.

The relay runs as the user `tafel`, who must be able to read the files:

```sh
sudo chmod -R a+rX /etc/tafel/fonts
```

Then set `FONTS_DIR` in `/etc/tafel.env` and restart the relay:

```sh
FONTS_DIR=/etc/tafel/fonts
```

The log lists the fonts it found, and names every font and file it left out, with the reason. Restart the relay after each change to the folder.

## Check the license

::: warning
Anyone who can open your server's address can download the font files, even without a board password. Use only fonts whose license allows use on websites.
:::

## Where the fonts show

- **On your server:** on every board, also one that is not shared. A browser loads a font only when a board uses it or the menu is opened.
- **In PNG and PDF exports:** yes.
- **In SVG exports:** only where the font is installed. The file names the font but does not contain it, so that you do not pass on the font files.
- **In the local version, or on another server:** the same font if that server offers one of the same name, or if it is installed on the device. Otherwise the text appears in Standard. The board keeps the name, so the font is back once the board is opened from your server.

If you remove a font, its text appears in Standard too, until you add a font of that name again.
