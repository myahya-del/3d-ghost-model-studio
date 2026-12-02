# 3D Ghost Model Studio

Moosa Yahya · CS 319 · Sprint 2

Design garment mockups in a web browser using React, Three.js, and Vite. The browser processes models, artwork, and exports locally.

## Run the app

[Open 3D Ghost Model Studio](https://myahya-del.github.io/3d-ghost-model-studio/) in Chrome or Edge. No installation or account is needed.

### Run from source (optional)

Use Node.js 22.12 or newer and a current Chrome or Edge browser with WebGL 2. In this folder, run:

```sh
npm install
npm run dev
```

Open the local URL Vite prints and leave the terminal open. No account or configuration file is needed. To make a production build, run `npm run build`, then `npm run preview` to open the build locally.

## Try Sprint 2

1. The Classic Tee still opens by default. Choose **Stitched Mannequin Set** at the bottom of the model list to switch to the hoodie and pants. The library also includes Essential, Denim, Zip Pullover, Long Sleeve, and Studio Tee. You can import a local GLB or FBX and change the model size.
2. Pick a **Garment color**, then use **Contrast stitching** to change the thread across the set. The black and white mannequin controls are separate. Try a different fabric combination with **Primary fabric**, **Blend fabric**, and **Fabric blend**.
3. Switch between **front**, **back**, **left**, and **right**, or turn on the 360° preview. Add `public/sample-design.png` and adjust the print. A `.txt` upload displays a file-type message. The app accepts PNG, JPEG, and WebP artwork, up to eight prints.
4. Click **Export PNG** for a 4K still. Choose the checkerboard for a transparent background. **Export 360° Video** records a WebM, and **Export 360° APNG** makes a smaller looping image.

Fabric textures, texture repeat, custom backdrops, studio lighting, and print placement are still available. The model list is now on the left, the garment stays in the middle, and fabric, artwork, and scene settings are on the right.

## Automated tests

Run `npm test` from this folder. Tests cover fabric blend values and bounds, artwork validation and capacity, and export orientations and sizes.

## Known limits

- The mannequin set is a visual mockup. The fit and drape still need improvement, especially where the fabric rests on the body.
- Fabric percentages adjust the preview material. They are not a cloth simulation or a source of production measurements.
- The preset stores settings and placement details in the current browser, but cannot reopen a full saved project with its original uploads.
- WebM capture depends on browser and device support. The APNG uses a 640-pixel long edge to keep browser memory use manageable.
