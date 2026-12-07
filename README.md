# 3D Ghost Model Studio

Moosa Yahya · CS 319 · Sprint 3

Design garment mockups in a web browser using React, Three.js, and Vite. The browser processes models, artwork, and exports locally.

## Run the app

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

## Sprint 3 workshop

Choose **Stitched Streetwear Set** to edit a named seam. Use **Contrast stitching** to change the other seams together, or **Use overall color** to clear a seam override. **Show stitching** gives a quick comparison with the thread hidden.

Under **Fitting and finish**, adjust the drape preview or select a fitting body. Drape is a visual adjustment and can show overlap where the garment and body shapes do not match. It does not estimate production fit. Save a colorway to compare fabric, thread and drape settings later in the same browser. Colorways store settings and are limited to the built-in garments.

**Export front + back** saves a side-by-side PNG at 3840 by 1920. **Export garment GLB** saves the customized garment geometry and materials. Keep using image and video exports to share placed artwork. To open Sprint 3, follow the local setup above. The [earlier Sprint 2 demo](https://myahya-del.github.io/3d-ghost-model-studio/) is also available in a browser.

### Fitting body credits

- **BASE MALE BODY [MESHY]** by EthanFromEngland, [Sketchfab](https://sketchfab.com/3d-models/base-male-body-meshy-aedfb58aa9fc47b9a6b93bfb654d084e), CC BY 4.0.
- **Stylized Female Base Mesh** by ijiklvn, [Sketchfab](https://sketchfab.com/3d-models/stylized-female-base-mesh-ed45a59e679243be925ba34824d3b45f), CC BY 4.0.

The studio centers, scales and recolors both fitting bodies for preview.
