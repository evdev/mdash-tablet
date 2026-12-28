# lamejs

`lamejs.iife.js` is the unchanged browser build of
[@breezystack/lamejs 1.2.7](https://www.npmjs.com/package/@breezystack/lamejs/v/1.2.7), an MP3 encoder in JavaScript.
It is a port of [LAME](https://lame.sourceforge.net), which mDash Tablet uses to turn an announcement into an MP3.

- License: LGPL-3.0 (`COPYING.LESSER`, `COPYING`), and the notice of its authors in `LICENSE-LAME.txt`.
- Source: https://github.com/shijinyu/lamejs

The build cuts the file in two (`mdt-mp3-1.js`, `mdt-mp3-2.js`), because a hub file has a size limit, and the tablet
puts them together again. To use another version of the library, replace `lamejs.iife.js` and run `npm run build`.
It must define `lamejs.Mp3Encoder`.
