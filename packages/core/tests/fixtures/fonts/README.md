# Font fixtures

`NotoColorEmoji-Trophy.woff2` is Noto Color Emoji 2.055 (googlefonts/noto-emoji `d95d1b7`) with only the trophy, U+1F3C6. Its licence is `NotoColorEmoji-OFL.txt`. It was made with fontTools 4.69.1 from the font in `@fontsource/noto-color-emoji` 6.0.1:

```sh
pyftsubset files/noto-color-emoji-emoji-400-normal.woff2 --unicodes=1F3C6 --flavor=woff2 --output-file=NotoColorEmoji-Trophy.woff2
```
