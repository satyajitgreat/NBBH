# Embedded receipt fonts

The backend embeds subsets of the regular Noto Sans Bengali and Noto Sans Devanagari TrueType fonts using PDFKit. These unmodified version 2.002 fonts are licensed under the SIL Open Font License 1.1. Keep the license files with the fonts when packaging the server.

- [Noto Sans Bengali](https://github.com/notofonts/noto-fonts/blob/main/hinted/ttf/NotoSansBengali/NotoSansBengali-Regular.ttf)
- [Noto Sans Devanagari](https://github.com/notofonts/noto-fonts/blob/main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf)

Use the static TrueType files. Compressed web subsets failed to embed composite glyphs during local testing. Run the multilingual and multi-page cases in `tests/guest-service.mjs` when updating PDFKit or fonts.
