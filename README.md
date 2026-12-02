# 3D Ghost Model Studio

Moosa Yahya · CS 319 · Sprint 1

A web app for previewing artwork on a Classic Tee. It runs locally in the browser with React, Three.js, and Vite. Your uploads stay on your computer.

## Run the source

Use Node.js 22.12 or newer and a current Chrome or Edge browser with WebGL 2. Open a terminal in this folder and run:

```sh
npm install
npm run dev
```

Open the local address Vite prints. No account, environment file, or external service is needed. The original Classic Tee model is `public/classic-tee.glb`.

To build the web app, run `npm run build`. The build goes into `dist/`. To try the build, run `npm run preview` and open the local address it prints.

## Try Sprint 1

1. Wait for the Classic Tee to load. Select a garment color and switch between **front** and **back**.
2. Select **Add one or more prints** and choose `public/sample-design.png`. Use the placement controls to move, resize, rotate, or fade the print.
3. Select **Export PNG** and open the downloaded mockup.
4. To see the upload validation message, try choosing a `.txt` file. You may need to change the file picker filter to **All files**, or type the filename into the picker.
5. Select **Start over** to clear the current mockup.

## Limits

The Classic Tee is the only garment. The preset control stores basic settings in this browser, but it does not reopen a full project or restore uploaded artwork. Browser support for video recording varies.

## Starting point

This Sprint 1 version adapts the existing Threadlab 3D DTF Garment Studio v0.2.0 source (`0001824ea58631b4b3cf88eccf8b12eac0274df8`). It keeps the original Classic Tee GLB and rendering tools, uses new 3D Ghost Model Studio branding, and limits the browser version to one garment.
