import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import UPNG from 'upng-js';
import { FABRIC_OPTIONS, MAX_ARTWORK, mixFabric, selectArtworkFiles } from './studio-rules.js';
import { animationExportSize, stillExportSize } from './export-rules.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { bindDrape, updateDrape, loadColorways, saveColorways } from './workshop.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type BuiltInModelKey =
  | 'essential'
  | 'denim'
  | 'classicTee'
  | 'zipPullover'
  | 'longSleeveTee'
  | 'studioTee'
  | 'stitchedMannequin'
  | 'stitchedStreetwear';
type ModelKey = BuiltInModelKey | 'custom';
type GarmentSide = 'front' | 'back' | 'left' | 'right';
type FabricKind = keyof typeof FABRIC_OPTIONS;

type ModelSource = {
  id: ModelKey;
  label: string;
  detail: string;
  path: string;
  type: 'fbx' | 'glb';
  editableMeshKeywords?: string[];
  editableMaterialNames?: string[];
  excludedMeshPrefixes?: string[];
  stitchMaterialNames?: string[];
  mannequinMeshKeywords?: string[];
};

type Artwork = {
  id: string;
  name: string;
  url: string;
  side: GarmentSide;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  tint: string;
  colorize: boolean;
  aspect: number;
};

type ViewportApi = {
  exportPng: (filename: string) => Promise<void>;
  exportAnimatedPng: (filename: string) => Promise<void>;
  recordRotation: (filename: string) => Promise<void>;
  exportModel: (filename: string) => Promise<void>;
  exportViews: (filename: string) => Promise<void>;
  resetCamera: () => void;
};

type RotationCapture = {
  startTime: number;
  duration: number;
  startRotation: number;
  finish: () => void;
};

const BUILT_IN_MODELS: Record<BuiltInModelKey, ModelSource> = {
  essential: {
    id: 'essential',
    label: 'Essential',
    detail: 'Low-poly fleece',
    path: `${import.meta.env.BASE_URL}models/low-poly-hoodie/source/hudiLP.fbx`,
    type: 'fbx',
  },
  denim: {
    id: 'denim',
    label: 'Denim',
    detail: 'Structured wash',
    path: `${import.meta.env.BASE_URL}models/denim-hoodie/source/HODIE_8.glb`,
    type: 'glb',
    editableMeshKeywords: ['shirt', 'hood'],
  },
  classicTee: {
    id: 'classicTee',
    label: 'Classic Tee',
    detail: 'Sculpted short sleeve',
    path: `${import.meta.env.BASE_URL}classic-tee.glb`,
    type: 'glb',
  },
  zipPullover: {
    id: 'zipPullover',
    label: 'Zip Pullover',
    detail: 'Lightweight zip layer',
    path: `${import.meta.env.BASE_URL}models/imported/zip-pullover/model.glb`,
    type: 'glb',
    editableMeshKeywords: ['pullover_low'],
  },
  longSleeveTee: {
    id: 'longSleeveTee',
    label: 'Long Sleeve',
    detail: 'Heavy cotton silhouette',
    path: `${import.meta.env.BASE_URL}models/imported/long-sleeve-tee/model.glb`,
    type: 'glb',
  },
  studioTee: {
    id: 'studioTee',
    label: 'Studio Tee',
    detail: 'Clean production base',
    path: `${import.meta.env.BASE_URL}models/imported/gltf-tee/model.glb`,
    type: 'glb',
  },
  stitchedMannequin: {
    id: 'stitchedMannequin',
    label: 'Stitched Mannequin Set',
    detail: 'Hoodie, pants & contrast seams',
    path: `${import.meta.env.BASE_URL}models/imported/stitched-mannequin-set/model.glb`,
    type: 'glb',
    editableMaterialNames: ['COTTON_TRUE_BLACK_SNOW_WHITE_STITCH'],
    stitchMaterialNames: ['CLEAN_SNOW_WHITE_STITCH_ONLY'],
    mannequinMeshKeywords: ['body', 'shoes'],
  },
  stitchedStreetwear: {
    id: 'stitchedStreetwear',
    label: 'Stitched Streetwear Set',
    detail: 'Hoodie and pants with individual seams',
    path: `${import.meta.env.BASE_URL}models/streetwear-stitched.glb`,
    type: 'glb',
    editableMaterialNames: ['Studio_Cotton', 'Studio_Ribbing'],
    stitchMaterialNames: ['Studio_Stitches'],
    mannequinMeshKeywords: ['mannequin'],
  },
};

const GARMENT_SWATCHES = ['#171717', '#eeeae2', '#294f9f', '#6f7561', '#8c2f33', '#c88da5'];
const ARTWORK_SWATCHES = ['#ffffff', '#171717', '#ef4444', '#2365d8', '#d7ff52', '#ff2f92'];
const BACKDROP_SWATCHES = ['#ebe8e1', '#161715', '#d8d4ca', '#c9d9e5', '#e7d2cd'];

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function disposeGroup(group: THREE.Group) {
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
      material.dispose();
    });
  });
  group.clear();
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

async function saveExportBlob(blob: Blob, filename: string) {
  downloadBlob(blob, filename);
}

function drawFabricPattern(context: CanvasRenderingContext2D, kind: FabricKind, strength: number) {
  context.save();
  context.globalAlpha = strength;
  context.lineWidth = 1;
  if (kind === 'cotton') {
    context.strokeStyle = '#b9b9b9';
    for (let offset = 0; offset <= 256; offset += 8) {
      context.beginPath(); context.moveTo(offset, 0); context.lineTo(offset, 256); context.stroke();
      context.beginPath(); context.moveTo(0, offset); context.lineTo(256, offset); context.stroke();
    }
  } else if (kind === 'polyester') {
    context.strokeStyle = '#a7a7a7';
    for (let offset = -256; offset <= 256; offset += 9) {
      context.beginPath(); context.moveTo(offset, 0); context.lineTo(offset + 256, 256); context.stroke();
    }
  } else if (kind === 'fleece') {
    context.fillStyle = '#a4a4a4';
    for (let index = 0; index < 850; index += 1) {
      const x = (index * 47) % 256;
      const y = (index * 83 + Math.floor(index / 7) * 19) % 256;
      const radius = 0.5 + (index % 3) * 0.35;
      context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
    }
  } else if (kind === 'denim') {
    context.strokeStyle = '#969696';
    context.lineWidth = 1.35;
    for (let offset = -256; offset <= 256; offset += 6) {
      context.beginPath(); context.moveTo(offset, 0); context.lineTo(offset + 256, 256); context.stroke();
    }
    context.globalAlpha = strength * 0.35;
    for (let offset = 0; offset <= 512; offset += 18) {
      context.beginPath(); context.moveTo(offset, 0); context.lineTo(offset - 256, 256); context.stroke();
    }
  } else {
    const gradient = context.createLinearGradient(0, 0, 256, 0);
    gradient.addColorStop(0, '#b9b9b9'); gradient.addColorStop(0.5, '#ffffff'); gradient.addColorStop(1, '#b9b9b9');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  context.restore();
}

function createFabricTexture(primary: FabricKind, secondary: FabricKind, secondaryPercent: number, repeat: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 256, 256);
  const secondaryMix = secondaryPercent / 100;
  drawFabricPattern(context, primary, (1 - secondaryMix) * 0.16);
  drawFabricPattern(context, secondary, secondaryMix * 0.16);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.needsUpdate = true;
  return texture;
}

function grayscaleFabricTexture(texture: THREE.Texture, repeat: number) {
  const image = texture.image as CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
  const sourceWidth = image.naturalWidth || image.width || 512;
  const sourceHeight = image.naturalHeight || image.height || 512;
  const ratio = Math.min(1, 1024 / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * ratio));
  canvas.height = Math.max(1, Math.round(sourceHeight * ratio));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return texture;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const luminance = (pixels.data[index] * 0.2126 + pixels.data[index + 1] * 0.7152 + pixels.data[index + 2] * 0.0722) / 255;
    const neutral = Math.round(198 + luminance * 57);
    pixels.data[index] = neutral;
    pixels.data[index + 1] = neutral;
    pixels.data[index + 2] = neutral;
  }
  context.putImageData(pixels, 0, 0);
  texture.dispose();
  const grayscale = new THREE.CanvasTexture(canvas);
  grayscale.colorSpace = THREE.SRGBColorSpace;
  grayscale.wrapS = grayscale.wrapT = THREE.RepeatWrapping;
  grayscale.repeat.set(repeat, repeat);
  grayscale.needsUpdate = true;
  return grayscale;
}

function colorizeArtworkTexture(texture: THREE.Texture, tint: string) {
  const image = texture.image as HTMLImageElement;
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const limit = 2048;
  const ratio = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * ratio));
  canvas.height = Math.max(1, Math.round(sourceHeight * ratio));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return texture;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const tintValue = Number.parseInt(tint.slice(1), 16);
  const tintRed = (tintValue >> 16) & 255;
  const tintGreen = (tintValue >> 8) & 255;
  const tintBlue = tintValue & 255;
  for (let index = 0; index < pixels.data.length; index += 4) {
    if (pixels.data[index + 3] === 0) continue;
    pixels.data[index] = tintRed;
    pixels.data[index + 1] = tintGreen;
    pixels.data[index + 2] = tintBlue;
  }
  context.putImageData(pixels, 0, 0);
  texture.dispose();
  const colorized = new THREE.CanvasTexture(canvas);
  colorized.colorSpace = THREE.SRGBColorSpace;
  colorized.needsUpdate = true;
  return colorized;
}

function HoodieViewport({
  modelSource,
  garmentColor,
  garmentTextureUrl,
  textureScale,
  primaryFabric,
  secondaryFabric,
  secondaryFabricPercent,
  garmentScale,
  stitchColor,
  mannequinColor,
  seamColors,
  showStitching,
  drape,
  fittingBody,
  onSeamsChange,
  artworks,
  activeArtworkId,
  viewSide,
  backdropColor,
  backdropImageUrl,
  transparentBackground,
  autoSpin,
  lightIntensity,
  onArtworkChange,
  apiRef,
}: {
  modelSource: ModelSource;
  garmentColor: string;
  garmentTextureUrl: string;
  textureScale: number;
  primaryFabric: FabricKind;
  secondaryFabric: FabricKind;
  secondaryFabricPercent: number;
  garmentScale: number;
  stitchColor: string;
  mannequinColor: string;
  seamColors: Record<string, string>;
  showStitching: boolean;
  drape: number;
  fittingBody: string;
  onSeamsChange: (seams: string[]) => void;
  artworks: Artwork[];
  activeArtworkId: string | null;
  viewSide: GarmentSide;
  backdropColor: string;
  backdropImageUrl: string;
  transparentBackground: boolean;
  autoSpin: boolean;
  lightIntensity: number;
  onArtworkChange: (id: string, update: Partial<Artwork>) => void;
  apiRef: React.MutableRefObject<ViewportApi | null>;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelContainerRef = useRef<THREE.Group | null>(null);
  const garmentRootRef = useRef<THREE.Group | null>(null);
  const artworkGroupRef = useRef<THREE.Group | null>(null);
  const floorRef = useRef<THREE.Mesh | null>(null);
  const garmentMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const stitchMaterialsRef = useRef<THREE.MeshBasicMaterial[]>([]);
  const drapeBindings = useRef<ReturnType<typeof bindDrape>[]>([]);
  const drapeRef = useRef(drape);
  const fittingRoot = useRef<THREE.Group | null>(null);
  const loadedBounds = useRef<THREE.Box3 | null>(null);
  useEffect(() => { drapeRef.current = drape; }, [drape]);
  const mannequinMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const garmentMeshesRef = useRef<THREE.Mesh[]>([]);
  const garmentBoundsRef = useRef<THREE.Box3 | null>(null);
  const spinRef = useRef(autoSpin);
  const sideRef = useRef(viewSide);
  const garmentScaleRef = useRef(garmentScale);
  const rotationCaptureRef = useRef<RotationCapture | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const [modelReadyVersion, setModelReadyVersion] = useState(0);
  const [fitLoadVersion, setFitLoadVersion] = useState(0);
  const [status, setStatus] = useState('Preparing garment');
  const [error, setError] = useState('');

  const activeArtwork = artworks.find((artwork) => artwork.id === activeArtworkId) ?? null;

  useEffect(() => { spinRef.current = autoSpin; }, [autoSpin]);
  useEffect(() => { sideRef.current = viewSide; }, [viewSide]);
  useEffect(() => { garmentScaleRef.current = garmentScale; }, [garmentScale]);
  useEffect(() => {
    if (keyLightRef.current) keyLightRef.current.intensity = lightIntensity;
  }, [lightIntensity]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let disposed = false;
    let frame = 0;
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 100);
    camera.position.set(0, 0.2, 5.8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const roomEnvironment = new RoomEnvironment();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const environmentTexture = pmremGenerator.fromScene(roomEnvironment, 0.04).texture;
    scene.environment = environmentTexture;
    roomEnvironment.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 2.2;
    controls.maxDistance = 7;
    controls.target.set(0, 0.1, 0);
    controlsRef.current = controls;

    scene.add(new THREE.HemisphereLight('#fffaf2', '#66717b', 2.7));
    const keyLight = new THREE.DirectionalLight('#ffffff', lightIntensity);
    keyLight.position.set(3.5, 5, 4);
    keyLight.castShadow = true;
    keyLightRef.current = keyLight;
    scene.add(keyLight);
    const frontFill = new THREE.DirectionalLight('#f4f7ff', 2.2);
    frontFill.position.set(-3, 1.5, 4.5);
    scene.add(frontFill);
    const rim = new THREE.DirectionalLight('#dceeff', 2.5);
    rim.position.set(-4, 2.5, -3.5);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 96),
      new THREE.MeshStandardMaterial({ color: '#cbc7bd', roughness: 1, transparent: true, opacity: 0.48 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.47;
    floor.receiveShadow = true;
    scene.add(floor);
    floorRef.current = floor;

    const modelContainer = new THREE.Group();
    const artworkGroup = new THREE.Group();
    modelContainer.add(artworkGroup);
    scene.add(modelContainer);
    modelContainerRef.current = modelContainer;
    artworkGroupRef.current = artworkGroup;

    let exportMode: 'still' | 'animation' | 'video' | null = null;
    const resize = () => {
      if (exportMode) return;
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    resize();

    const animate = () => {
      const target = ({ front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 } as Record<GarmentSide, number>)[sideRef.current];
      const rotationCapture = rotationCaptureRef.current;
      if (rotationCapture) {
        const progress = clamp((performance.now() - rotationCapture.startTime) / rotationCapture.duration, 0, 1);
        modelContainer.rotation.y = rotationCapture.startRotation + Math.PI * 2 * progress;
        if (progress >= 1) {
          rotationCaptureRef.current = null;
          rotationCapture.finish();
        }
      } else if (spinRef.current) modelContainer.rotation.y += 0.008;
      else {
        const difference = Math.atan2(Math.sin(target - modelContainer.rotation.y), Math.cos(target - modelContainer.rotation.y));
        modelContainer.rotation.y += difference * 0.09;
      }
      controls.update();
      if (exportMode !== 'still' && exportMode !== 'animation') renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    animate();

    const beginHighResolution = (mode: 'still' | 'video') => {
      if (exportMode) throw new Error('Wait for the current export to finish.');
      const { width, height } = stillExportSize(mount.clientWidth, mount.clientHeight);
      const device = renderer.getContext();
      if (device.getParameter(device.MAX_RENDERBUFFER_SIZE) < Math.max(width, height)) {
        throw new Error('This graphics device cannot render a 4K export.');
      }
      const originalPixelRatio = renderer.getPixelRatio();
      exportMode = mode;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      return () => {
        exportMode = null;
        renderer.setPixelRatio(originalPixelRatio);
        resize();
        renderer.render(scene, camera);
      };
    };

    apiRef.current = {
      async exportPng(filename) {
        const restore = beginHighResolution('still');
        let blob: Blob;
        try {
          renderer.render(scene, camera);
          blob = await new Promise<Blob>((resolve, reject) => {
            renderer.domElement.toBlob((result) => result ? resolve(result) : reject(new Error('The PNG could not be encoded.')), 'image/png');
          });
        } finally {
          restore();
        }
        await saveExportBlob(blob, filename);
      },
      async exportAnimatedPng(filename) {
        if (exportMode) throw new Error('Wait for the current export to finish.');
        const frameCount = 60;
        const { width: frameWidth, height: frameHeight } = animationExportSize(renderer.domElement.width, renderer.domElement.height);
        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = frameWidth;
        frameCanvas.height = frameHeight;
        const context = frameCanvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('The animated PNG canvas could not be created.');
        const frames: ArrayBuffer[] = [];
        const previousRotation = modelContainer.rotation.y;
        const previousControlsEnabled = controls.enabled;
        exportMode = 'animation';
        controls.enabled = false;
        spinRef.current = false;
        try {
          for (let index = 0; index < frameCount; index += 1) {
            modelContainer.rotation.y = previousRotation + (Math.PI * 2 * index) / frameCount;
            renderer.render(scene, camera);
            context.clearRect(0, 0, frameWidth, frameHeight);
            context.drawImage(renderer.domElement, 0, 0, frameWidth, frameHeight);
            frames.push(new Uint8Array(context.getImageData(0, 0, frameWidth, frameHeight).data).buffer);
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
        } finally {
          exportMode = null;
          modelContainer.rotation.y = previousRotation;
          controls.enabled = previousControlsEnabled;
          resize();
          renderer.render(scene, camera);
        }
        const encoded = UPNG.encode(frames, frameWidth, frameHeight, 256, Array(frameCount).fill(50));
        await saveExportBlob(new Blob([encoded], { type: 'image/png' }), filename);
      },
      recordRotation(filename) {
        return new Promise<void>((resolve, reject) => {
          if (exportMode) {
            reject(new Error('A rotation is already being recorded.'));
            return;
          }

          if (typeof MediaRecorder === 'undefined' || typeof renderer.domElement.captureStream !== 'function') {
            reject(new Error('Video recording is not supported by this browser.'));
            return;
          }

          const mimeType = [
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
          ].find((type) => MediaRecorder.isTypeSupported(type));

          const restoreResolution = beginHighResolution('video');
          let stream: MediaStream;
          try {
            renderer.render(scene, camera);
            stream = renderer.domElement.captureStream(30);
          } catch (error) {
            restoreResolution();
            reject(error);
            return;
          }
          const chunks: Blob[] = [];
          const previousControlsEnabled = controls.enabled;
          controls.enabled = false;
          spinRef.current = false;

          let recorder: MediaRecorder;
          try {
            recorder = new MediaRecorder(stream, {
              ...(mimeType ? { mimeType } : {}),
              videoBitsPerSecond: 30_000_000,
            });
          } catch (reason) {
            controls.enabled = previousControlsEnabled;
            stream.getTracks().forEach((track) => track.stop());
            restoreResolution();
            reject(reason instanceof Error ? reason : new Error('Video recording could not start.'));
            return;
          }

          const restore = () => {
            controls.enabled = previousControlsEnabled;
            stream.getTracks().forEach((track) => track.stop());
            restoreResolution();
          };

          recorder.ondataavailable = (event) => {
            if (event.data.size > 0) chunks.push(event.data);
          };
          recorder.onerror = () => {
            rotationCaptureRef.current = null;
            restore();
            reject(new Error('The 360° video could not be recorded.'));
          };
          recorder.onstop = () => {
            restore();
            if (!chunks.length) {
              reject(new Error('The browser did not produce a video file.'));
              return;
            }
            const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
            void saveExportBlob(blob, filename).then(() => resolve()).catch((reason) => {
              reject(reason instanceof Error ? reason : new Error('The video could not be saved.'));
            });
          };

          try {
            recorder.start(100);
          } catch (error) {
            restore();
            reject(error);
            return;
          }
          rotationCaptureRef.current = {
            startTime: performance.now(),
            duration: 6_000,
            startRotation: modelContainer.rotation.y,
            finish: () => window.setTimeout(() => {
              if (recorder.state !== 'inactive') recorder.stop();
            }, 120),
          };
        });
      },
      async exportModel(filename) {
        const root = garmentRootRef.current;
        if (!root) throw new Error('Wait for the garment to load.');
        const exportRoot = root.clone(true);
        const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
        const hidden: THREE.Object3D[] = [];
        exportRoot.traverse((object) => {
          const material = object instanceof THREE.Mesh ? object.material : null;
          if (!object.visible || (material instanceof THREE.Material && !material.visible)) hidden.push(object);
        });
        hidden.forEach((object) => object.removeFromParent());
        const result = await new GLTFExporter().parseAsync(exportRoot, { binary: true });
        if (!(result instanceof ArrayBuffer)) throw new Error('The GLB could not be encoded.');
        await saveExportBlob(new Blob([result], { type: 'model/gltf-binary' }), filename);
      },
      async exportViews(filename) {
        if (!garmentRootRef.current) throw new Error('Wait for the garment to load.');
        const restore = beginHighResolution('still');
        const originalRotation = modelContainer.rotation.y;
        const originalPosition = camera.position.clone();
        const originalTarget = controls.target.clone();
        const originalAspect = camera.aspect;
        const faceSize = 1920;
        const result = document.createElement('canvas');
        result.width = faceSize * 2;
        result.height = faceSize;
        try {
          const context = result.getContext('2d');
          if (!context) throw new Error('The comparison image could not be created.');
          renderer.setSize(faceSize, faceSize, false);
          camera.aspect = 1;
          camera.position.set(0, 0.2, 5.8);
          controls.target.set(0, 0.1, 0);
          controls.update();
          camera.updateProjectionMatrix();
          for (const [index, rotation] of [0, Math.PI].entries()) {
            modelContainer.rotation.y = rotation;
            renderer.render(scene, camera);
            context.drawImage(renderer.domElement, index * faceSize, 0);
          }
        } finally {
          modelContainer.rotation.y = originalRotation;
          camera.position.copy(originalPosition);
          controls.target.copy(originalTarget);
          camera.aspect = originalAspect;
          controls.update();
          restore();
        }
        const blob = await new Promise<Blob>((resolve, reject) => {
          result.toBlob((image) => image ? resolve(image) : reject(new Error('The comparison image could not be encoded.')), 'image/png');
        });
        await saveExportBlob(blob, filename);
      },
      resetCamera() {
        camera.position.set(0, 0.2, 5.8);
        controls.target.set(0, 0.1, 0);
        controls.update();
      },
    };

    const prepareMaterial = (material: THREE.Material) => {
      const next = material instanceof THREE.MeshStandardMaterial
        ? material.clone()
        : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
      next.userData.originalMap = next.map;
      next.color.set(garmentColor);
      next.roughness = Math.max(next.roughness ?? 0.78, 0.65);
      next.metalness = Math.min(next.metalness ?? 0, 0.08);
      garmentMaterialsRef.current.push(next);
      return next;
    };

    const prepareStitchMaterial = (mesh: THREE.Mesh, material: THREE.Material) => {
      const next = new THREE.MeshBasicMaterial({
        color: stitchColor,
        // The seam geometry in this source is double-sided. Keep that property
        // when removing scene lighting from the stitch color calculation.
        side: material.side,
        alphaTest: material.alphaTest,
        transparent: material.transparent,
        opacity: material.opacity,
        depthTest: material.depthTest,
        depthWrite: material.depthWrite,
        polygonOffset: material.polygonOffset,
        polygonOffsetFactor: material.polygonOffsetFactor,
        polygonOffsetUnits: material.polygonOffsetUnits,
        toneMapped: false,
        vertexColors: false,
      });
      next.name = material.name;
      next.userData.seam = mesh.name.startsWith('Stitch_') ? mesh.name.slice(7).replaceAll('_', ' ') : '';
      stitchMaterialsRef.current.push(next);
      return next;
    };

    const prepareMannequinMaterial = (material: THREE.Material) => {
      const next = material instanceof THREE.MeshStandardMaterial
        ? material.clone()
        : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
      next.map = null;
      next.color.set(mannequinColor);
      next.roughness = 0.82;
      next.metalness = 0;
      mannequinMaterialsRef.current.push(next);
      return next;
    };

    const isEditableGarmentMaterial = (mesh: THREE.Mesh, material: THREE.Material) => {
      const meshName = mesh.name.toLowerCase();
      if (modelSource.editableMaterialNames?.length) {
        return modelSource.editableMaterialNames.some((name) => material.name.toLowerCase() === name.toLowerCase());
      }
      if (modelSource.editableMeshKeywords?.length) {
        return modelSource.editableMeshKeywords.some((keyword) => meshName.includes(keyword.toLowerCase()));
      }
      if (modelSource.excludedMeshPrefixes?.some((prefix) => meshName.startsWith(prefix.toLowerCase()))) {
        return false;
      }
      return true;
    };

    const isStitchMaterial = (material: THREE.Material) => modelSource.stitchMaterialNames?.some((name) => material.name.toLowerCase() === name.toLowerCase()) ?? false;
    const isMannequinMesh = (mesh: THREE.Mesh) => modelSource.mannequinMeshKeywords?.some((keyword) => mesh.name.toLowerCase().includes(keyword.toLowerCase())) ?? false;

    const load = async () => {
      setStatus(`Loading ${modelSource.label.toLowerCase()} model`);
      setError('');
      garmentMaterialsRef.current = [];
      stitchMaterialsRef.current = [];
      mannequinMaterialsRef.current = [];
      garmentMeshesRef.current = [];
      drapeBindings.current = [];
      onSeamsChange([]);
      try {
        let source: THREE.Group;
        if (modelSource.type === 'glb') {
          const gltf = await new GLTFLoader().loadAsync(modelSource.path);
          source = gltf.scene;
        } else {
          source = await new FBXLoader().loadAsync(modelSource.path);
        }

        if (modelSource.id === 'essential') {
          const loader = new THREE.TextureLoader();
          const [baseColor, normal, roughness, ao, metallic] = await Promise.all([
            loader.loadAsync(`${import.meta.env.BASE_URL}models/low-poly-hoodie/textures/hudiLP_Mat_BaseColor.png`),
            loader.loadAsync(`${import.meta.env.BASE_URL}models/low-poly-hoodie/textures/hudiLP_Mat_NormalOpenGL.png`),
            loader.loadAsync(`${import.meta.env.BASE_URL}models/low-poly-hoodie/textures/hudiLP_Mat_Roughness.png`),
            loader.loadAsync(`${import.meta.env.BASE_URL}models/low-poly-hoodie/textures/hudiLP_Mat_AO.png`),
            loader.loadAsync(`${import.meta.env.BASE_URL}models/low-poly-hoodie/textures/hudiLP_Mat_Metallic.png`),
          ]);
          baseColor.colorSpace = THREE.SRGBColorSpace;
          source.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            child.material = new THREE.MeshStandardMaterial({
              color: garmentColor,
              map: baseColor,
              normalMap: normal,
              roughnessMap: roughness,
              aoMap: ao,
              metalnessMap: metallic,
              roughness: 0.9,
              metalness: 0,
            });
          });
        }

        if (disposed) return;
        const baseOrientation = new THREE.Group();
        baseOrientation.add(source);
        baseOrientation.rotation.y = modelSource.id === 'essential' ? Math.PI : 0;
        const initialBox = new THREE.Box3().setFromObject(baseOrientation);
        const center = initialBox.getCenter(new THREE.Vector3());
        const size = initialBox.getSize(new THREE.Vector3());
        source.position.sub(center);
        const normalized = new THREE.Group();
        normalized.add(baseOrientation);
        normalized.userData.baseScale = 2.72 / Math.max(size.x, size.y, size.z);
        normalized.scale.setScalar(normalized.userData.baseScale * garmentScaleRef.current);
        modelContainer.add(normalized);
        garmentRootRef.current = normalized;

        modelContainer.updateMatrixWorld(true);
        const localToRoot = normalized.matrixWorld.clone().invert();
        source.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.castShadow = true;
          child.receiveShadow = true;
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          const editableMaterials = materials.filter((material) => !isMannequinMesh(child) && !isStitchMaterial(material) && isEditableGarmentMaterial(child, material));
          if (editableMaterials.length) garmentMeshesRef.current.push(child);
          if (modelSource.stitchMaterialNames && (editableMaterials.length || materials.some(isStitchMaterial))) {
            child.geometry = child.geometry.clone();
            const meshToRoot = localToRoot.clone().multiply(child.matrixWorld);
            drapeBindings.current.push(bindDrape(child.geometry, meshToRoot, size.y));
          }
          const prepared = materials.map((material) => {
            if (isMannequinMesh(child)) return prepareMannequinMaterial(material);
            if (isStitchMaterial(material)) return prepareStitchMaterial(child, material);
            return editableMaterials.includes(material) ? prepareMaterial(material) : material;
          });
          child.material = prepared.length === 1 ? prepared[0] : prepared;
        });

        onSeamsChange([...new Set(stitchMaterialsRef.current.map((material) => material.userData.seam).filter(Boolean))]);
        drapeBindings.current.forEach((binding) => updateDrape(binding, drapeRef.current));
        const currentRotation = modelContainer.rotation.y;
        modelContainer.rotation.y = 0;
        modelContainer.updateMatrixWorld(true);
        garmentBoundsRef.current = new THREE.Box3().setFromObject(normalized);
        loadedBounds.current = garmentBoundsRef.current.clone();
        setFitLoadVersion((version) => version + 1);
        modelContainer.rotation.y = currentRotation;
        modelContainer.updateMatrixWorld(true);
        setModelReadyVersion((version) => version + 1);
        setStatus('');
      } catch (reason) {
        console.error(reason);
        if (!disposed) {
          setError('This model could not be loaded. Try a GLB or FBX file.');
          setStatus('');
        }
      }
    };
    void load();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      controls.dispose();
      rotationCaptureRef.current = null;
      environmentTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
      });
      renderer.domElement.remove();
      apiRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      modelContainerRef.current = null;
      garmentRootRef.current = null;
      artworkGroupRef.current = null;
      floorRef.current = null;
      garmentBoundsRef.current = null;
      garmentMaterialsRef.current = [];
      stitchMaterialsRef.current = [];
      mannequinMaterialsRef.current = [];
      garmentMeshesRef.current = [];
    };
  }, [modelSource.path, modelSource.id, modelSource.label, modelSource.type, modelSource.editableMaterialNames, modelSource.editableMeshKeywords, modelSource.excludedMeshPrefixes, apiRef]);

  useEffect(() => {
    const root = garmentRootRef.current;
    const modelContainer = modelContainerRef.current;
    if (!root || !modelContainer || typeof root.userData.baseScale !== 'number') return;
    root.scale.setScalar(root.userData.baseScale * garmentScale);
    drapeBindings.current.forEach((binding) => updateDrape(binding, drape));
    const savedRotation = modelContainer.rotation.y;
    modelContainer.rotation.y = 0;
    modelContainer.updateMatrixWorld(true);
    garmentBoundsRef.current = new THREE.Box3().setFromObject(root);
    modelContainer.rotation.y = savedRotation;
    modelContainer.updateMatrixWorld(true);
    setModelReadyVersion((version) => version + 1);
  }, [garmentScale, drape]);

  useEffect(() => {
    const container = modelContainerRef.current;
    const bounds = loadedBounds.current;
    const bodyMaterials = mannequinMaterialsRef.current;
    bodyMaterials.forEach((material) => { material.visible = fittingBody === 'built-in'; });
    if (!container || !bounds || !['male', 'female'].includes(fittingBody)) return;
    let cancelled = false;
    new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/fitting-${fittingBody}.glb`)
      .then(({ scene }) => {
        if (cancelled) { disposeGroup(scene); return; }
        const box = new THREE.Box3().setFromObject(scene);
        const middle = box.getCenter(new THREE.Vector3());
        const height = box.getSize(new THREE.Vector3()).y;
        const scale = bounds.getSize(new THREE.Vector3()).y / Math.max(height, 0.01) * 0.98;
        const wrapper = new THREE.Group();
        wrapper.add(scene);
        scene.position.sub(middle);
        wrapper.scale.setScalar(scale);
        wrapper.position.copy(bounds.getCenter(new THREE.Vector3()));
        const material = new THREE.MeshStandardMaterial({ color: mannequinColor, roughness: 0.87 });
        scene.traverse((object) => {
          if (!(object instanceof THREE.Mesh)) return;
          object.material = material;
        });
        fittingRoot.current = wrapper;
        container.add(wrapper);
      })
      .catch(() => { if (!cancelled) setError('The selected fitting body could not load.'); });
    return () => {
      cancelled = true;
      if (fittingRoot.current) {
        disposeGroup(fittingRoot.current);
        fittingRoot.current.removeFromParent();
        fittingRoot.current = null;
      }
    };
  }, [fittingBody, fitLoadVersion, mannequinColor]);

  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const floor = floorRef.current;
    if (!scene || !renderer || !floor) return;
    let backgroundTexture: THREE.Texture | null = null;
    if (transparentBackground) {
      scene.background = null;
      scene.fog = null;
      floor.visible = false;
      renderer.setClearColor(0x000000, 0);
      return;
    }

    floor.visible = true;
    renderer.setClearAlpha(1);
    scene.fog = new THREE.Fog(backdropColor, 6.5, 12);
    if (!backdropImageUrl) {
      scene.background = new THREE.Color(backdropColor);
      return;
    }
    let cancelled = false;
    new THREE.TextureLoader().load(backdropImageUrl, (texture) => {
      if (cancelled) return texture.dispose();
      texture.colorSpace = THREE.SRGBColorSpace;
      backgroundTexture = texture;
      scene.background = texture;
    });
    return () => {
      cancelled = true;
      backgroundTexture?.dispose();
    };
  }, [backdropColor, backdropImageUrl, transparentBackground, modelSource.path]);

  useEffect(() => {
    const materials = garmentMaterialsRef.current;
    if (!materials.length) return;
    const { roughness, metalness } = mixFabric(primaryFabric, secondaryFabric, secondaryFabricPercent);
    let active = true;
    let surfaceTexture: THREE.Texture | null = null;
    const applySurface = (texture: THREE.Texture) => {
      if (!active) return texture.dispose();
      surfaceTexture = texture;
      materials.forEach((material) => {
        material.color.set(garmentColor);
        if (modelSource.id === 'stitchedMannequin') material.color.multiplyScalar(0.36);
        material.map = texture;
        material.roughness = roughness;
        material.metalness = metalness;
        material.needsUpdate = true;
      });
    };

    if (!garmentTextureUrl) {
      const fabricTexture = createFabricTexture(primaryFabric, secondaryFabric, secondaryFabricPercent, textureScale);
      if (fabricTexture) applySurface(fabricTexture);
    } else {
      new THREE.TextureLoader().load(garmentTextureUrl, (texture) => {
        if (!active) return texture.dispose();
        texture.colorSpace = THREE.SRGBColorSpace;
        applySurface(grayscaleFabricTexture(texture, textureScale));
      });
    }

    return () => {
      active = false;
      if (surfaceTexture) {
        materials.forEach((material) => {
          if (material.map === surfaceTexture) material.map = null;
        });
        surfaceTexture.dispose();
      }
    };
  }, [garmentColor, garmentTextureUrl, textureScale, primaryFabric, secondaryFabric, secondaryFabricPercent, modelReadyVersion, modelSource.id]);

  useEffect(() => {
    stitchMaterialsRef.current.forEach((material) => {
      material.color.set(seamColors[material.userData.seam] ?? stitchColor);
      material.visible = showStitching;
      material.needsUpdate = true;
    });
  }, [stitchColor, seamColors, showStitching, modelReadyVersion]);

  useEffect(() => {
    mannequinMaterialsRef.current.forEach((material) => {
      material.color.set(mannequinColor);
      material.needsUpdate = true;
    });
  }, [mannequinColor, modelReadyVersion]);

  useEffect(() => {
    const group = artworkGroupRef.current;
    const bounds = garmentBoundsRef.current;
    const modelContainer = modelContainerRef.current;
    const garmentMeshes = garmentMeshesRef.current;
    if (!group || !bounds || !modelContainer || !garmentMeshes.length) return;
    disposeGroup(group);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    let cancelled = false;
    const loader = new THREE.TextureLoader();

    artworks.forEach((artwork, index) => {
      loader.load(artwork.url, (texture) => {
        if (cancelled || !artworkGroupRef.current) return texture.dispose();
        texture.colorSpace = THREE.SRGBColorSpace;
        const printTexture = artwork.colorize ? colorizeArtworkTexture(texture, artwork.tint) : texture;
        const height = size.y * 0.24 * artwork.scale;
        const width = height * artwork.aspect;
        const x = center.x + (artwork.x / 100) * size.x * 0.4;
        const y = center.y + (artwork.y / 100) * size.y * 0.34;
        const raycaster = new THREE.Raycaster();
        const sideConfig: Record<GarmentSide, { origin: THREE.Vector3; direction: THREE.Vector3; rotation: number }> = {
          front: { origin: new THREE.Vector3(x, y, bounds.max.z + size.z * 2), direction: new THREE.Vector3(0, 0, -1), rotation: 0 },
          back: { origin: new THREE.Vector3(x, y, bounds.min.z - size.z * 2), direction: new THREE.Vector3(0, 0, 1), rotation: Math.PI },
          left: { origin: new THREE.Vector3(bounds.min.x - size.x * 2, y, center.z), direction: new THREE.Vector3(1, 0, 0), rotation: -Math.PI / 2 },
          right: { origin: new THREE.Vector3(bounds.max.x + size.x * 2, y, center.z), direction: new THREE.Vector3(-1, 0, 0), rotation: Math.PI / 2 },
        };
        const config = sideConfig[artwork.side];
        const rayOrigin = config.origin.clone();
        const rayDirection = config.direction.clone();
        const savedRotation = modelContainer.rotation.y;
        modelContainer.rotation.y = 0;
        modelContainer.updateMatrixWorld(true);
        raycaster.set(rayOrigin, rayDirection);
        let hit = raycaster.intersectObjects(garmentMeshes, false)[0];
        if (!hit) {
          rayOrigin.x = center.x;
          rayOrigin.z = center.z;
          rayOrigin.y = center.y;
          raycaster.set(rayOrigin, rayDirection);
          hit = raycaster.intersectObjects(garmentMeshes, false)[0];
        }
        if (!hit || !(hit.object instanceof THREE.Mesh)) {
          modelContainer.rotation.y = savedRotation;
          modelContainer.updateMatrixWorld(true);
          printTexture.dispose();
          return;
        }
        const orientation = new THREE.Euler(0, config.rotation, THREE.MathUtils.degToRad(artwork.rotation));
        const geometry = new DecalGeometry(
          hit.object,
          hit.point,
          orientation,
          new THREE.Vector3(width, height, Math.max(size.z * 0.5, height * 0.2)),
        );
        const material = new THREE.MeshBasicMaterial({
          map: printTexture,
          color: '#ffffff',
          transparent: true,
          opacity: artwork.opacity,
          alphaTest: 0.015,
          depthWrite: false,
          side: THREE.FrontSide,
          polygonOffset: true,
          polygonOffsetFactor: -4,
        });
        const decal = new THREE.Mesh(geometry, material);
        decal.renderOrder = 10 + index;
        artworkGroupRef.current.add(decal);
        modelContainer.rotation.y = savedRotation;
        modelContainer.updateMatrixWorld(true);
      });
    });

    return () => {
      cancelled = true;
      if (artworkGroupRef.current) disposeGroup(artworkGroupRef.current);
    };
  }, [artworks, modelReadyVersion]);

  const beginDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!activeArtwork) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const originalX = activeArtwork.x;
    const originalY = activeArtwork.y;
    const move = (moveEvent: PointerEvent) => {
      onArtworkChange(activeArtwork.id, {
        x: clamp(originalX + (moveEvent.clientX - startX) / 2.2, -100, 100),
        y: clamp(originalY - (moveEvent.clientY - startY) / 2.2, -100, 100),
      });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
  };

  const beginScale = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!activeArtwork) return;
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const originalScale = activeArtwork.scale;
    const move = (moveEvent: PointerEvent) => {
      onArtworkChange(activeArtwork.id, { scale: clamp(originalScale + (moveEvent.clientY - startY) / 120, 0.03, 3) });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
  };

  return (
    <div className={`viewport ${transparentBackground ? 'is-transparent' : ''}`} ref={mountRef} aria-label="Interactive 3D garment preview">
      {status && <div className="viewport-status"><span className="spinner" />{status}</div>}
      {error && <div className="viewport-error">{error}</div>}
      {activeArtwork && activeArtwork.side === viewSide && !autoSpin && (
        <div
          className="design-transform"
          onPointerDown={beginDrag}
          style={{
            left: `calc(50% + ${activeArtwork.x * 1.15}px)`,
            top: `calc(49% - ${activeArtwork.y * 1.15}px)`,
            width: `${clamp(92 * activeArtwork.scale * activeArtwork.aspect, 14, 330)}px`,
            height: `${clamp(92 * activeArtwork.scale, 14, 300)}px`,
            transform: `translate(-50%, -50%) rotate(${activeArtwork.rotation}deg)`,
          }}
          aria-label="Drag selected artwork to reposition it"
        >
          <span className="transform-handle handle-nw" />
          <button type="button" className="transform-handle handle-se" onPointerDown={beginScale} aria-label="Drag to resize artwork" />
        </div>
      )}
      <div className="orbit-hint">Drag artwork to place · Drag outside it to rotate garment</div>
    </div>
  );
}

export default function Home() {
  const [modelKey, setModelKey] = useState<ModelKey>('classicTee');
  const [customModel, setCustomModel] = useState<ModelSource | null>(null);
  const [garmentColor, setGarmentColor] = useState('#171717');
  const [garmentTextureUrl, setGarmentTextureUrl] = useState('');
  const [garmentTextureName, setGarmentTextureName] = useState('');
  const [stitchColor, setStitchColor] = useState('#ffffff');
  const [mannequinColor, setMannequinColor] = useState('#171717');
  const [seams, setSeams] = useState<string[]>([]);
  const [seamColors, setSeamColors] = useState<Record<string, string>>({});
  const [selectedSeam, setSelectedSeam] = useState('');
  const [showStitching, setShowStitching] = useState(true);
  const [drape, setDrape] = useState(0);
  const [fittingBody, setFittingBody] = useState('built-in');
  const [colorways, setColorways] = useState(() => loadColorways(window.localStorage));
  const [colorwayName, setColorwayName] = useState('');
  const [workshopMessage, setWorkshopMessage] = useState('');
  const activeSeam = seams.includes(selectedSeam) ? selectedSeam : seams[0];
  const [workshopExport, setWorkshopExport] = useState(false);

  const rememberColorway = () => {
    const name = colorwayName.trim();
    if (!name || modelKey === 'custom') return;
    const next = [...colorways.filter((entry) => entry.name !== name), {
      name, modelKey, garmentColor, stitchColor, seamColors, mannequinColor,
      primaryFabric, secondaryFabric, secondaryFabricPercent, textureScale, drape,
    }].slice(-12);
    if (!saveColorways(localStorage, next)) {
      setWorkshopMessage('This browser could not save the colorway.');
      return;
    }
    setColorways(next);
    setColorwayName('');
    setWorkshopMessage(`Saved ${name}.`);
  };

  const applyColorway = (entry: ReturnType<typeof loadColorways>[number]) => {
    if (!(entry.modelKey in BUILT_IN_MODELS)) return;
    setModelKey(entry.modelKey as BuiltInModelKey);
    setGarmentColor(entry.garmentColor);
    setStitchColor(entry.stitchColor);
    setSeamColors(entry.seamColors);
    setMannequinColor(entry.mannequinColor);
    setPrimaryFabric(entry.primaryFabric as FabricKind);
    setSecondaryFabric(entry.secondaryFabric as FabricKind);
    setSecondaryFabricPercent(entry.secondaryFabricPercent);
    setTextureScale(entry.textureScale);
    setDrape(entry.drape);
    setWorkshopMessage(`Loaded ${entry.name}.`);
  };

  const removeColorway = (name: string) => {
    const next = colorways.filter((entry) => entry.name !== name);
    if (saveColorways(localStorage, next)) {
      setColorways(next);
      setWorkshopMessage(`Removed ${name}.`);
    }
  };

  const exportWorkshop = async (type: 'exportModel' | 'exportViews') => {
    const api = viewportApiRef.current;
    if (!api) return;
    setWorkshopExport(true);
    try {
      await api[type](type === 'exportModel' ? '3D-Ghost-Model-Studio-Garment.glb' : '3D-Ghost-Model-Studio-Front-Back.png');
      setWorkshopMessage('Export finished.');
    } catch (error) {
      setWorkshopMessage(error instanceof Error ? error.message : 'The export did not finish.');
    } finally {
      setWorkshopExport(false);
    }
  };
  const [textureScale, setTextureScale] = useState(3);
  const [primaryFabric, setPrimaryFabric] = useState<FabricKind>('cotton');
  const [secondaryFabric, setSecondaryFabric] = useState<FabricKind>('polyester');
  const [secondaryFabricPercent, setSecondaryFabricPercent] = useState(0);
  const [garmentScale, setGarmentScale] = useState(1);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [artworkMessage, setArtworkMessage] = useState('');
  const artworkUploadRef = useRef(0);
  const [activeArtworkId, setActiveArtworkId] = useState<string | null>(null);
  const [viewSide, setViewSide] = useState<GarmentSide>('front');
  const [backdropColor, setBackdropColor] = useState('#ebe8e1');
  const [backdropImageUrl, setBackdropImageUrl] = useState('');
  const [backdropImageName, setBackdropImageName] = useState('');
  const [transparentBackground, setTransparentBackground] = useState(false);
  const [autoSpin, setAutoSpin] = useState(false);
  const [lightIntensity, setLightIntensity] = useState(4.4);
  const [saveStatus, setSaveStatus] = useState('New mockup');
  const [isRecording, setIsRecording] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingApng, setIsExportingApng] = useState(false);
  const viewportApiRef = useRef<ViewportApi | null>(null);
  const artworkInputRef = useRef<HTMLInputElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const backdropInputRef = useRef<HTMLInputElement>(null);

  const modelSource = useMemo(() => {
    if (modelKey === 'custom' && customModel) return customModel;
    return BUILT_IN_MODELS[modelKey === 'custom' ? 'classicTee' : modelKey];
  }, [modelKey, customModel]);

  const activeArtwork = artworks.find((artwork) => artwork.id === activeArtworkId) ?? null;
  const exportModelName = modelSource.label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

  const updateArtwork = (id: string, update: Partial<Artwork>) => {
    setArtworks((current) => current.map((artwork) => artwork.id === id ? { ...artwork, ...update } : artwork));
    setSaveStatus('Unsaved changes');
  };

  const addArtworkFiles = (files: FileList | null) => {
    if (!files) return;
    setArtworkMessage('');
    const generation = artworkUploadRef.current;
    const { accepted, message } = selectArtworkFiles(files, artworks.length);
    setArtworkMessage(message);
    accepted.forEach((file) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        if (generation !== artworkUploadRef.current) { URL.revokeObjectURL(url); return; }
        const id = crypto.randomUUID();
        const artwork: Artwork = {
          id,
          name: file.name,
          url,
          side: viewSide,
          x: 0,
          y: modelKey === 'stitchedMannequin' ? 35 : 0,
          scale: 0.72,
          rotation: 0,
          opacity: 1,
          tint: '#ffffff',
          colorize: false,
          aspect: image.naturalWidth / Math.max(image.naturalHeight, 1),
        };
        setArtworks((current) => [...current, artwork].slice(0, MAX_ARTWORK));
        setActiveArtworkId(id);
        setAutoSpin(false);
        setSaveStatus('Unsaved changes');
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        if (generation === artworkUploadRef.current) setArtworkMessage('This image could not be opened. Try another file.');
      };
      image.src = url;
    });
    if (artworkInputRef.current) artworkInputRef.current.value = '';
  };

  const removeArtwork = (id: string) => {
    setArtworks((current) => {
      const removed = current.find((artwork) => artwork.id === id);
      if (removed) URL.revokeObjectURL(removed.url);
      return current.filter((artwork) => artwork.id !== id);
    });
    if (activeArtworkId === id) setActiveArtworkId(null);
    setSaveStatus('Unsaved changes');
  };

  const handleTextureFile = (file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    if (garmentTextureUrl) URL.revokeObjectURL(garmentTextureUrl);
    setGarmentTextureUrl(URL.createObjectURL(file));
    setGarmentTextureName(file.name);
    setSaveStatus('Unsaved changes');
  };

  const handleBackdropFile = (file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    if (backdropImageUrl) URL.revokeObjectURL(backdropImageUrl);
    setBackdropImageUrl(URL.createObjectURL(file));
    setBackdropImageName(file.name);
    setTransparentBackground(false);
    setSaveStatus('Unsaved changes');
  };

  const handleModelFile = (file: File | undefined) => {
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (extension !== 'glb' && extension !== 'fbx') return;
    if (customModel?.path) URL.revokeObjectURL(customModel.path);
    const next: ModelSource = {
      id: 'custom',
      label: file.name.replace(/\.(glb|fbx)$/i, ''),
      detail: `Local ${extension.toUpperCase()} model`,
      path: URL.createObjectURL(file),
      type: extension,
    };
    setCustomModel(next);
    setModelKey('custom');
    artworkUploadRef.current += 1;
    setArtworks([]);
    setArtworkMessage('');
    setActiveArtworkId(null);
    setSaveStatus('Unsaved changes');
  };

  const savePreset = () => {
    localStorage.setItem('3d-ghost-model-studio-preset', JSON.stringify({
      modelKey: modelKey === 'custom' ? 'classicTee' : modelKey,
      garmentColor,
      stitchColor,
      mannequinColor,
      textureScale,
      primaryFabric,
      secondaryFabric,
      secondaryFabricPercent,
      garmentScale,
      backdropColor,
      transparentBackground,
      lightIntensity,
      placements: artworks.map(({ id, name, side, x, y, scale, rotation, opacity, tint, colorize, aspect }) => ({ id, name, side, x, y, scale, rotation, opacity, tint, colorize, aspect })),
    }));
    setSaveStatus('Preset saved');
  };

  const resetStudio = () => {
    artworks.forEach((artwork) => URL.revokeObjectURL(artwork.url));
    if (garmentTextureUrl) URL.revokeObjectURL(garmentTextureUrl);
    if (backdropImageUrl) URL.revokeObjectURL(backdropImageUrl);
    setModelKey('classicTee');
    setGarmentColor('#171717');
    setStitchColor('#ffffff');
    setMannequinColor('#171717');
    setSeamColors({});
    setShowStitching(true);
    setDrape(0);
    setFittingBody('built-in');
    setGarmentTextureUrl('');
    setGarmentTextureName('');
    setTextureScale(3);
    setPrimaryFabric('cotton');
    setSecondaryFabric('polyester');
    setSecondaryFabricPercent(0);
    setGarmentScale(1);
    artworkUploadRef.current += 1;
    setArtworks([]);
    setArtworkMessage('');
    setActiveArtworkId(null);
    setViewSide('front');
    setBackdropColor('#ebe8e1');
    setBackdropImageUrl('');
    setBackdropImageName('');
    setTransparentBackground(false);
    setAutoSpin(false);
    setLightIntensity(4.4);
    setSaveStatus('Reset complete');
    viewportApiRef.current?.resetCamera();
  };

  const exportRotation = async () => {
    if (isRecording || !viewportApiRef.current) return;
    setIsRecording(true);
    setAutoSpin(false);
    setSaveStatus('Recording 360° video');
    try {
      await viewportApiRef.current.recordRotation(`3D-Ghost-Model-Studio-${exportModelName}-360-Rotation.webm`);
      setSaveStatus('360° video exported');
    } catch (reason) {
      console.error(reason);
      setSaveStatus(reason instanceof Error ? reason.message : 'Video export failed');
    } finally {
      setIsRecording(false);
    }
  };

  const exportPng = async () => {
    if (isExportingPng || !viewportApiRef.current) return;
    setIsExportingPng(true);
    setAutoSpin(false);
    setSaveStatus('Rendering PNG');
    try {
      await viewportApiRef.current.exportPng(`3D-Ghost-Model-Studio-${exportModelName}-DTF-Mockup.png`);
      setSaveStatus('PNG exported');
    } catch (reason) {
      console.error(reason);
      setSaveStatus(reason instanceof Error ? reason.message : 'PNG export failed');
    } finally {
      setIsExportingPng(false);
    }
  };

  const exportAnimatedPng = async () => {
    if (isExportingApng || !viewportApiRef.current) return;
    setIsExportingApng(true);
    setAutoSpin(false);
    setSaveStatus('Rendering animated 360° PNG');
    try {
      await viewportApiRef.current.exportAnimatedPng(`3D-Ghost-Model-Studio-${exportModelName}-360-Rotation-Animated.png`);
      setSaveStatus('Animated 360° PNG exported');
    } catch (reason) {
      console.error(reason);
      setSaveStatus(reason instanceof Error ? reason.message : 'Animated PNG export failed');
    } finally {
      setIsExportingApng(false);
    }
  };

  return (
    <main className="studio-shell">
      <input ref={artworkInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => addArtworkFiles(event.target.files)} />
      <input ref={textureInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => handleTextureFile(event.target.files?.[0])} />
      <input ref={modelInputRef} className="visually-hidden" type="file" accept=".glb,.fbx" onChange={(event) => handleModelFile(event.target.files?.[0])} />
      <input ref={backdropInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => handleBackdropFile(event.target.files?.[0])} />

      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <span>3D Ghost Model Studio</span>
        </div>
        <div className="top-actions">
          <button className="status-button" type="button" onClick={savePreset}>{saveStatus}</button>
          <button className="button button-ghost" type="button" onClick={resetStudio}>Start over</button>
          <button className="button button-video" type="button" onClick={() => void exportRotation()} disabled={isRecording}>{isRecording ? 'Recording 360°…' : 'Export 360° Video'}</button>
          <button className="button button-video" type="button" onClick={() => void exportAnimatedPng()} disabled={isExportingApng}>{isExportingApng ? 'Rendering APNG…' : 'Export 360° APNG'}</button>
          <button className="button button-dark" type="button" onClick={() => void exportPng()} disabled={isExportingPng}>{isExportingPng ? 'Rendering PNG…' : 'Export PNG'}</button>
        </div>
      </header>

      <div className="studio-grid">
        <aside className="control-panel model-panel">
          <div className="panel-heading">
            <p className="eyebrow">Garment generator</p>
            <h1>Build your garment</h1>
            <p>Switch garments, replace fabrics, layer DTF prints, and export a garment mockup.</p>
          </div>

          <section className="control-section">
            <div className="section-title"><span>01</span><h2>Garment model</h2></div>
            <div className="model-options">
              {(Object.keys(BUILT_IN_MODELS) as BuiltInModelKey[]).map((key) => (
                <button type="button" key={key} className={`model-option ${modelKey === key ? 'is-active' : ''}`} onClick={() => setModelKey(key)} aria-pressed={modelKey === key}>
                  <span className="garment-glyph">⌁</span>
                  <span><strong>{BUILT_IN_MODELS[key].label}</strong><small>{BUILT_IN_MODELS[key].detail}</small></span>
                  <span className="radio-dot" />
                </button>
              ))}
              {customModel && (
                <button type="button" className={`model-option ${modelKey === 'custom' ? 'is-active' : ''}`} onClick={() => setModelKey('custom')}>
                  <span className="garment-glyph">3D</span>
                  <span><strong>{customModel.label}</strong><small>{customModel.detail}</small></span>
                  <span className="radio-dot" />
                </button>
              )}
            </div>
            <button className="text-action" type="button" onClick={() => modelInputRef.current?.click()}>＋ Import another GLB or FBX model</button>
            <label className="range-row"><span>Garment size</span><output>{garmentScale.toFixed(2)}×</output><input type="range" min="0.6" max="1.5" step="0.01" value={garmentScale} onChange={(event) => { setGarmentScale(Number(event.target.value)); setSaveStatus('Unsaved changes'); }} /></label>
          </section>
          <section className="control-section workshop">
            <h2>Fitting and finish</h2>
            <label>
              <span>Fitting body</span>
              <select aria-label="Fitting body" value={fittingBody} onChange={(event) => setFittingBody(event.target.value)}>
                <option value="built-in">Original model</option>
                <option value="none">Garment only</option>
                <option value="male">Male fitting body</option>
                <option value="female">Female fitting body</option>
              </select>
            </label>
            {modelSource.stitchMaterialNames && <label className="range-row">
              <span>Drape preview</span><output>{drape}%</output>
              <input aria-label="Drape preview" type="range" min="0" max="100" value={drape} onChange={(event) => setDrape(Number(event.target.value))} />
            </label>}
            <p>Compare how the garment hangs. The fitting view is a visual guide.</p>
            <div className="workshop-actions">
              <button type="button" disabled={workshopExport} onClick={() => void exportWorkshop('exportViews')}>Export front + back</button>
              <button type="button" disabled={workshopExport} onClick={() => void exportWorkshop('exportModel')}>Export garment GLB</button>
            </div>
          </section>
          <section className="control-section workshop">
            <h2>Saved colorways</h2>
            <label><span>Colorway name</span><input value={colorwayName} maxLength={40} onChange={(event) => setColorwayName(event.target.value)} /></label>
            <button type="button" disabled={!colorwayName.trim() || modelKey === 'custom'} onClick={rememberColorway}>Save colorway</button>
            {colorways.map((entry) => <div className="colorway-row" key={entry.name}>
              <button type="button" onClick={() => applyColorway(entry)}>{entry.name}</button>
              <button type="button" aria-label={`Remove colorway ${entry.name}`} onClick={() => removeColorway(entry.name)}>Remove</button>
            </div>)}
            {workshopMessage && <p role="status">{workshopMessage}</p>}
          </section>
        </aside>

        <aside className="control-panel customization-panel">
          <section className="control-section">
            <div className="section-title"><span>02</span><h2>Fabric</h2></div>
            <label className="field-label">Garment color</label>
            <div className="swatches">
              {GARMENT_SWATCHES.map((swatch) => (
                <button type="button" key={swatch} className={`swatch ${garmentColor === swatch ? 'is-active' : ''}`} style={{ '--swatch': swatch } as React.CSSProperties} onClick={() => { setGarmentColor(swatch); setSaveStatus('Unsaved changes'); }} aria-label={`Set garment color to ${swatch}`} />
              ))}
              <label className="custom-color" title="Choose a custom garment color">
                <input type="color" value={garmentColor} onChange={(event) => { setGarmentColor(event.target.value); setSaveStatus('Unsaved changes'); }} />
                <span>+</span>
              </label>
            </div>
            {modelSource.stitchMaterialNames && (
              <div className="special-material-card">
                <label className="field-label">Contrast stitching</label>
                <div className="special-material-row">
                  <input aria-label="Stitch color" type="color" value={stitchColor} onChange={(event) => { setStitchColor(event.target.value); setSaveStatus('Unsaved changes'); }} />
                  <output>{stitchColor.toUpperCase()}</output>
                </div>
                <label className="stitch-visibility"><input type="checkbox" checked={showStitching} onChange={(event) => setShowStitching(event.target.checked)} /> Show stitching</label>
                {activeSeam && <div className="workshop seam-workshop">
                  <label><span>Individual seam</span><select aria-label="Individual seam" value={activeSeam} onChange={(event) => setSelectedSeam(event.target.value)}>{seams.map((seam) => <option key={seam}>{seam}</option>)}</select></label>
                  <div className="special-material-row">
                    <input type="color" aria-label="Selected seam color" value={seamColors[activeSeam] ?? stitchColor} onChange={(event) => setSeamColors({ ...seamColors, [activeSeam]: event.target.value })} />
                    <button type="button" disabled={!seamColors[activeSeam]} onClick={() => {
                      const next = { ...seamColors };
                      delete next[activeSeam];
                      setSeamColors(next);
                    }}>Use overall color</button>
                  </div>
                </div>}
                <label className="field-label">Mannequin color</label>
                <div className="mannequin-choice">
                  <button type="button" className={mannequinColor === '#171717' ? 'is-active' : ''} onClick={() => { setMannequinColor('#171717'); setSaveStatus('Unsaved changes'); }}>Black</button>
                  <button type="button" className={mannequinColor === '#ffffff' ? 'is-active' : ''} onClick={() => { setMannequinColor('#ffffff'); setSaveStatus('Unsaved changes'); }}>White</button>
                </div>
              </div>
            )}
            <div className="fabric-composer">
              <div className="fabric-select-grid">
                <label><span>Primary fabric</span><select value={primaryFabric} onChange={(event) => { setPrimaryFabric(event.target.value as FabricKind); setSaveStatus('Unsaved changes'); }}>{(Object.keys(FABRIC_OPTIONS) as FabricKind[]).map((fabric) => <option key={fabric} value={fabric}>{FABRIC_OPTIONS[fabric].label}</option>)}</select></label>
                <label><span>Blend fabric</span><select value={secondaryFabric} onChange={(event) => { setSecondaryFabric(event.target.value as FabricKind); setSaveStatus('Unsaved changes'); }}>{(Object.keys(FABRIC_OPTIONS) as FabricKind[]).map((fabric) => <option key={fabric} value={fabric}>{FABRIC_OPTIONS[fabric].label}</option>)}</select></label>
              </div>
              <label className="range-row"><span>Fabric blend</span><output>{100 - secondaryFabricPercent}% / {secondaryFabricPercent}%</output><input type="range" min="0" max="100" step="1" value={secondaryFabricPercent} onChange={(event) => { setSecondaryFabricPercent(Number(event.target.value)); setSaveStatus('Unsaved changes'); }} /></label>
              <p className="composition-summary">{100 - secondaryFabricPercent}% {FABRIC_OPTIONS[primaryFabric].label} · {secondaryFabricPercent}% {FABRIC_OPTIONS[secondaryFabric].label}</p>
            </div>
            <div className="file-row">
              <div><strong>Surface texture</strong><small>{garmentTextureName || 'Optional image override'}</small></div>
              <button type="button" onClick={() => textureInputRef.current?.click()}>{garmentTextureUrl ? 'Replace' : 'Upload'}</button>
            </div>
            <label className="range-row"><span>Texture repeat</span><output>{textureScale.toFixed(1)}×</output><input type="range" min="1" max="10" step="0.5" value={textureScale} onChange={(event) => setTextureScale(Number(event.target.value))} /></label>
            {garmentTextureUrl && (
              <button className="text-action danger" type="button" onClick={() => { URL.revokeObjectURL(garmentTextureUrl); setGarmentTextureUrl(''); setGarmentTextureName(''); }}>Remove custom texture</button>
            )}
          </section>

          <section className="control-section">
            <div className="section-title"><span>03</span><h2>DTF artwork</h2><span className="section-count">{artworks.length}/{MAX_ARTWORK}</span></div>
            <button type="button" className="upload-placeholder" onClick={() => artworkInputRef.current?.click()}>
              <span>＋</span><strong>Add one or more prints</strong><small>Transparent PNG recommended · JPG and WebP supported</small>
            </button>
            {artworkMessage && <p className="artwork-error" role="alert">{artworkMessage}</p>}
            {artworks.length > 0 && (
              <div className="artwork-list">
                {artworks.map((artwork) => (
                  <button type="button" key={artwork.id} className={`artwork-row ${activeArtworkId === artwork.id ? 'is-active' : ''}`} onClick={() => { setActiveArtworkId(artwork.id); setViewSide(artwork.side); setAutoSpin(false); }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={artwork.url} alt="" />
                    <span><strong>{artwork.name}</strong><small>{artwork.side} print</small></span>
                    <span className="remove-print" role="button" aria-label={`Remove ${artwork.name}`} onClick={(event) => { event.stopPropagation(); removeArtwork(artwork.id); }}>×</span>
                  </button>
                ))}
              </div>
            )}

            {activeArtwork && (
              <div className="placement-card">
                <div className="segmented">
                  {(['front', 'back', 'left', 'right'] as GarmentSide[]).map((side) => <button key={side} type="button" className={activeArtwork.side === side ? 'is-active' : ''} onClick={() => { updateArtwork(activeArtwork.id, { side }); setViewSide(side); }}>{side}</button>)}
                </div>
                <p className="microcopy">Drag the outlined print in the preview, or fine-tune it here.</p>
                <div className="print-swatches" aria-label="Quick print colors">
                  {ARTWORK_SWATCHES.map((swatch) => (
                    <button
                      type="button"
                      key={swatch}
                      className={`print-swatch ${activeArtwork.colorize && activeArtwork.tint === swatch ? 'is-active' : ''}`}
                      style={{ '--swatch': swatch } as React.CSSProperties}
                      onClick={() => updateArtwork(activeArtwork.id, { tint: swatch, colorize: true })}
                      aria-label={`Set print color to ${swatch}`}
                      title={swatch.toUpperCase()}
                    />
                  ))}
                </div>
                <div className="artwork-color-row">
                  <label><span>Print color</span><input type="color" value={activeArtwork.tint} onChange={(event) => updateArtwork(activeArtwork.id, { tint: event.target.value, colorize: true })} /></label>
                  <output>{activeArtwork.colorize ? activeArtwork.tint.toUpperCase() : 'Original'}</output>
                  <button type="button" onClick={() => updateArtwork(activeArtwork.id, { tint: '#ffffff', colorize: false })}>Original</button>
                </div>
                <label className="range-row"><span>Horizontal</span><output>{Math.round(activeArtwork.x)}</output><input type="range" min="-100" max="100" value={activeArtwork.x} onChange={(event) => updateArtwork(activeArtwork.id, { x: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Vertical</span><output>{Math.round(activeArtwork.y)}</output><input type="range" min="-100" max="100" value={activeArtwork.y} onChange={(event) => updateArtwork(activeArtwork.id, { y: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Scale</span><output>{activeArtwork.scale.toFixed(2)}×</output><input type="range" min="0.03" max="3" step="0.01" value={activeArtwork.scale} onChange={(event) => updateArtwork(activeArtwork.id, { scale: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Rotation</span><output>{Math.round(activeArtwork.rotation)}°</output><input type="range" min="-180" max="180" value={activeArtwork.rotation} onChange={(event) => updateArtwork(activeArtwork.id, { rotation: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Opacity</span><output>{Math.round(activeArtwork.opacity * 100)}%</output><input type="range" min="0.2" max="1" step="0.01" value={activeArtwork.opacity} onChange={(event) => updateArtwork(activeArtwork.id, { opacity: Number(event.target.value) })} /></label>
              </div>
            )}
          </section>

          <section className="control-section no-border">
            <div className="section-title"><span>04</span><h2>Scene</h2></div>
            <label className="field-label">Backdrop color</label>
            <div className="swatches compact">
              <button type="button" className={`swatch swatch-transparent ${transparentBackground ? 'is-active' : ''}`} onClick={() => { setTransparentBackground(true); setBackdropImageUrl(''); setBackdropImageName(''); setSaveStatus('Transparent PNG ready'); }} aria-label="Use no background for transparent PNG export" title="No background" />
              {BACKDROP_SWATCHES.map((swatch) => <button type="button" key={swatch} className={`swatch ${backdropColor === swatch && !backdropImageUrl && !transparentBackground ? 'is-active' : ''}`} style={{ '--swatch': swatch } as React.CSSProperties} onClick={() => { setBackdropColor(swatch); setBackdropImageUrl(''); setBackdropImageName(''); setTransparentBackground(false); }} aria-label={`Set background to ${swatch}`} />)}
              <label className="custom-color"><input type="color" value={backdropColor} onChange={(event) => { setBackdropColor(event.target.value); setBackdropImageUrl(''); setTransparentBackground(false); }} /><span>+</span></label>
            </div>
            <p className="microcopy">Choose the checkerboard option to export only the model as a transparent PNG.</p>
            <div className="file-row">
              <div><strong>Backdrop image</strong><small>{backdropImageName || 'Optional JPG or PNG'}</small></div>
              <button type="button" onClick={() => backdropInputRef.current?.click()}>{backdropImageUrl ? 'Replace' : 'Upload'}</button>
            </div>
            <label className="range-row"><span>Studio light</span><output>{lightIntensity.toFixed(1)}</output><input type="range" min="1" max="8" step="0.1" value={lightIntensity} onChange={(event) => setLightIntensity(Number(event.target.value))} /></label>
          </section>
        </aside>

        <section className="stage-panel">
          <div className="stage-topline">
            <div><span className="live-dot" /> LIVE PREVIEW</div>
            <div className="stage-actions">
              <button type="button" className={autoSpin ? 'is-active' : ''} onClick={() => setAutoSpin((current) => !current)}>↻ 360° spin</button>
              <div className="view-toggle" aria-label="Garment view">
                {(['front', 'back', 'left', 'right'] as GarmentSide[]).map((side) => <button key={side} className={viewSide === side && !autoSpin ? 'is-active' : ''} type="button" onClick={() => { setViewSide(side); setAutoSpin(false); }}>{side}</button>)}
              </div>
            </div>
          </div>
          <HoodieViewport
            modelSource={modelSource}
            garmentColor={garmentColor}
            garmentTextureUrl={garmentTextureUrl}
            textureScale={textureScale}
            primaryFabric={primaryFabric}
            secondaryFabric={secondaryFabric}
            secondaryFabricPercent={secondaryFabricPercent}
            garmentScale={garmentScale}
            stitchColor={stitchColor}
            mannequinColor={mannequinColor}
            seamColors={modelKey === 'stitchedStreetwear' ? seamColors : {}}
            showStitching={showStitching}
            drape={drape}
            fittingBody={fittingBody}
            onSeamsChange={setSeams}
            artworks={artworks}
            activeArtworkId={activeArtworkId}
            viewSide={viewSide}
            backdropColor={backdropColor}
            backdropImageUrl={backdropImageUrl}
            transparentBackground={transparentBackground}
            autoSpin={autoSpin}
            lightIntensity={lightIntensity}
            onArtworkChange={updateArtwork}
            apiRef={viewportApiRef}
          />
          <div className="stage-footer">
            <span>{modelSource.label}</span><span>{viewSide} view</span><span>{artworks.length} print{artworks.length === 1 ? '' : 's'}</span><span>Three.js · local files only</span>
          </div>
        </section>
      </div>
    </main>
  );
}
