'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { createAnimation } from './apng';
import { encodeRotationVideo } from './rotation-video';
import ProductionStudio, { type ProductionHandle } from './production-studio';
import { PATTERNS } from './repeat-patterns';
import ArtworkComposer from './artwork-composer';
import type { EmbroideredArtwork } from './embroidery-studio';
import {EMBROIDERY_SIDES,MAX_STITCHES,parseEmbroidery,planEmbroidery,type EmbroideryProject} from './embroidery-plan';
import {embroideryTexture,THREAD_RELIEF_RANGE_MM} from './embroidery-graphic';
import type { DecorationSpec } from './tech-pack';
import {listSavedGarments, readLocalStudio, saveGarment, writeLocalStudio, type RecoveryCopy, type SavedGarment} from './local-studio-storage';
import type { GarmentArtworkFrame, GarmentArtworkGuide } from './artwork-engine';
import {readFileData, type WorkspaceHandle} from './editor-history';
import {
  DEFAULT_CONSTRUCTION, LIBRARY_BLANKS, LIBRARY_CATEGORIES,
  type Construction, type GarmentCategory, type LibraryBlankKey, type LibraryCategory,
} from './garment-library';
import { ARTICLE_NAMES, namedArticle, splitArticleGeometry, type Article } from './garment-articles';
import { REPEAT_PRINT_UV_CHANNEL, writeRepeatPrintUV } from './repeat-print-uv';
import { createFittingBody } from './fitting-body';
import { createPrintUniforms, FabricPrintDepth, makePrintMaterial, PRINT_FABRIC_LAYER, type PrintUniforms } from './fabric-print';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {StudioTools, DEFAULT_STUDIO, ROTATION_RESOLUTIONS, zipFiles, type StudioSettings, type PartInfo} from './studio-tools';
import { isHoodieSelection, type HoodieSelection } from './hoodie-sizing';
import { initialStudioTheme, STUDIO_BACKGROUNDS, StudioHeader, StudioInspectorHeading, StudioQuickGuide, StudioStageHud,
  WorkbenchTools, type StudioTheme, type StudioPanel, type StudioView} from './studio-layout';

type LegacyModelKey =
  | 'essential'
  | 'denim'
  | 'classicTee'
  | 'hangerTee'
  | 'relaxedTee'
  | 'zipPullover'
  | 'longSleeveTee'
  | 'studioTee'
  | 'stitchedMannequin'
  | 'aiprintgenStreetwear';
type BuiltInModelKey = LegacyModelKey | LibraryBlankKey;
type ModelKey = BuiltInModelKey | 'custom';
type GarmentSide = StudioView;
const SIDE_ANGLE: Record<GarmentSide, number> = { front: 0, back: 180, left: -90, right: 90 };
type FittingPreview = 'none' | 'male' | 'female';
type FabricKind = 'cotton' | 'polyester' | 'fleece' | 'denim' | 'spandex' | 'linen' | 'nylon' | 'wool' | 'canvas';
type FabricLook = {
  garmentColor: string;
  garmentTextureUrl: string;
  garmentTextureName: string;
  repeatPrint: boolean;
  textureScale: number;
  primaryFabric: FabricKind;
  secondaryFabric: FabricKind;
  secondaryFabricPercent: number;
};
type ArticleLooks = Partial<Record<Article, Partial<FabricLook>>>;
type GarmentPart = PartInfo & { articles: Article[] };

type Colorway = {
  id: string; name: string; color: string; stitch: string; preview: string;
  studio: Pick<StudioSettings,'weaveAngle'|'surfaceStrength'|'roughness'|'ribColor'|'ribIndependent'|'seamColors'>;
  fabric?: { primary: FabricKind; secondary: FabricKind; mix: number; scale: number; url: string; name: string; repeatPrint?: boolean };
};

type ModelSource = {
  id: ModelKey;
  label: string;
  detail: string;
  category?: GarmentCategory;
  thumbnail?: string;
  libraryId?: string;
  searchText?: string;
  path: string;
  type: 'fbx' | 'glb';
  construction?: Construction;
  editableMeshKeywords?: string[];
  editableMaterialNames?: string[];
  excludedMeshPrefixes?: string[];
  stitchMaterialNames?: string[];
  mannequinMeshKeywords?: string[];
  fittedBase?: Exclude<FittingPreview, 'none'>;
  hoodie?: HoodieSelection;
  hoodieFitRevision?:number;
};

type Artwork = {
  zone?: 'whole'|'torso'|'leftSleeve'|'rightSleeve'|'leftLeg'|'rightLeg'|'hood';
  composed?: boolean;
  frameSpan?: number;
  embroidery?: EmbroideredArtwork;
  mirror?: boolean;
  repeat?: number;
  hidden?: boolean;
  locked?: boolean;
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

const PRINT_ZONES = {whole:'Entire garment',torso:'Torso',leftSleeve:'Left sleeve',rightSleeve:'Right sleeve',
  leftLeg:'Left pant leg',rightLeg:'Right pant leg',hood:'Hood'};
const TOP_ZONES = ['whole', 'torso', 'leftSleeve', 'rightSleeve'] as const;
const LEG_ZONES = ['leftLeg', 'rightLeg'] as const;
const MODEL_PRINT_ZONES: Record<GarmentCategory, readonly (keyof typeof PRINT_ZONES)[]> = {
  Hoodies: [...TOP_ZONES, 'hood'],
  Tops: TOP_ZONES,
  Bottoms: ['whole', ...LEG_ZONES],
  Dresses: ['whole', 'torso'],
  Outerwear: TOP_ZONES,
  Sets: [...TOP_ZONES, ...LEG_ZONES],
};

function getModelPrintZones(model: ModelSource): readonly (keyof typeof PRINT_ZONES)[] {
  if (!model.category) return Object.keys(PRINT_ZONES) as (keyof typeof PRINT_ZONES)[];
  if (model.id === 'drawstring-skirt') return ['whole'];
  if (model.id === 'streetwear-set' || model.id === 'zip-and-pants') return [...MODEL_PRINT_ZONES.Sets, 'hood'];
  return MODEL_PRINT_ZONES[model.category];
}

const validHex = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const inside = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
const olderEmbroideryPreviews = new WeakMap<EmbroideryProject,ReturnType<typeof embroideryTexture>>();

function validEmbroideryArtwork(spec: EmbroideredArtwork) {
  const placement = spec?.placement;
  if(spec?.design!==undefined && parseEmbroidery(spec.design).id!==spec.designId)return false;
  return !!placement && typeof spec.designId === 'string' && typeof spec.name === 'string' &&
    [spec.width,spec.height].every(size => inside(size,.01,1250)) &&
    [spec.sewnWidth,spec.sewnHeight].every(size => inside(size,0,1250)) &&
    Number.isInteger(spec.stitches) && inside(spec.stitches,1,MAX_STITCHES) &&
    typeof placement.position === 'string' && EMBROIDERY_SIDES.includes(placement.side) &&
    inside(placement.x,-320,320) && inside(placement.y,-440,440) && inside(placement.rotation,-180,180) &&
    Array.isArray(spec.threads) && spec.threads.length > 0 && spec.threads.length <= 80 &&
    spec.threads.every(thread => thread && validHex(thread.color) && Number.isInteger(thread.stitches) && inside(thread.stitches,1,MAX_STITCHES)) &&
    spec.threads.reduce((total,thread)=>total+thread.stitches,0)===spec.stitches&&
    (spec.loft===undefined||inside(spec.loft,0,THREAD_RELIEF_RANGE_MM))&&
    (spec.relief===undefined||(typeof spec.relief==='string'&&spec.relief.length<12_000_000&&/^data:image\/png;base64,/.test(spec.relief)));
}

type ViewportApi = {
  exportModel: (filename:string)=>Promise<void>;
  exportViews: (filename:string)=>Promise<void>;
  exportFrames: (filename:string)=>Promise<void>;
  snapshot: () => Promise<string>;
  garmentGuide: (side: GarmentSide) => Promise<GarmentArtworkGuide>;
  garmentViews: () => Promise<{front:string;back:string;side:string}>;
  decorationSpecs: () => DecorationSpec[];
  focusDecoration: (id:string) => boolean;
  exportPng: (filename: string) => Promise<void>;
  exportAnimatedPng: (filename: string) => Promise<void>;
  recordRotation: (filenameStem: string) => Promise<void>;
  resetCamera: (keepZoom?: boolean) => void;
};

declare global {
  interface Window {
    __TAURI__?: {
      core?: {
        invoke: <T>(command: string, arguments_: Record<string, unknown>) => Promise<T>;
      };
    };
  }
}

const LEGACY_MODELS: Record<LegacyModelKey, ModelSource> = {
  essential: {
    id: 'essential',
    thumbnail: './models/blank-library/thumbs/essential.webp',
    category: 'Hoodies',
    label: 'Essential',
    detail: 'Low-poly fleece',
    path: './models/low-poly-hoodie/source/hudiLP.fbx',
    type: 'fbx',
  },
  denim: {
    id: 'denim',
    thumbnail: './models/blank-library/thumbs/denim.webp',
    category: 'Hoodies',
    label: 'Denim',
    detail: 'Structured wash',
    path: './models/denim-hoodie/source/HODIE_8.glb',
    type: 'glb',
    editableMeshKeywords: ['shirt', 'hood'],
  },
  classicTee: {
    id: 'classicTee',
    thumbnail: './models/blank-library/thumbs/classicTee.webp',
    category: 'Tops',
    label: 'Classic Tee',
    detail: 'Sculpted short sleeve',
    path: './models/imported/classic-tee/model.glb',
    type: 'glb',
  },
  zipPullover: {
    id: 'zipPullover',
    thumbnail: './models/blank-library/thumbs/zipPullover.webp',
    category: 'Hoodies',
    label: 'Zip Pullover',
    detail: 'Lightweight zip layer',
    path: './models/imported/zip-pullover/model.glb',
    type: 'glb',
    editableMeshKeywords: ['pullover_low'],
  },
  hangerTee: {
    id: 'hangerTee',
    label: 'Hanger Tee',
    category: 'Tops',
    detail: 'Retail display mockup',
    path: './models/imported/hanger-tee/model.glb',
    type: 'glb',
  },
  relaxedTee: {
    id: 'relaxedTee',
    thumbnail: './models/blank-library/thumbs/relaxedTee.webp',
    label: 'Relaxed Tee',
    category: 'Tops',
    detail: 'Detailed draped fit',
    path: './models/imported/relaxed-tee/model.glb',
    type: 'glb',
  },
  longSleeveTee: {
    id: 'longSleeveTee',
    thumbnail: './models/blank-library/thumbs/longSleeveTee.webp',
    category: 'Tops',
    label: 'Long Sleeve',
    detail: 'Heavy cotton silhouette',
    path: './models/imported/long-sleeve-tee/model.glb',
    type: 'glb',
  },
  studioTee: {
    id: 'studioTee',
    thumbnail: './models/blank-library/thumbs/studioTee.webp',
    category: 'Tops',
    label: 'Studio Tee',
    detail: 'Clean production base',
    path: './models/imported/gltf-tee/model.glb',
    type: 'glb',
  },
  stitchedMannequin: {
    id: 'stitchedMannequin',
    thumbnail: './models/blank-library/thumbs/stitchedMannequin.webp',
    category: 'Sets',
    label: 'Stitched Mannequin Set',
    detail: 'Hoodie, pants & contrast seams',
    path: './models/imported/stitched-mannequin-set/model.glb',
    type: 'glb',
    editableMaterialNames: ['COTTON_TRUE_BLACK_SNOW_WHITE_STITCH'],
    stitchMaterialNames: ['CLEAN_SNOW_WHITE_STITCH_ONLY'],
    mannequinMeshKeywords: ['body', 'shoes'],
  },
  aiprintgenStreetwear: {
    id: 'aiprintgenStreetwear',
    category: 'Sets',
    label: 'AIPRINTGEN Streetwear Set',
    detail: 'Single figure · editable double stitches',
    path: './models/imported/aiprintgen-streetwear-set/stitched.glb?revision=20260925-seams-4',
    type: 'glb',
    editableMaterialNames: ['Threadlab_Cotton','Threadlab_Ribbing'],
    stitchMaterialNames: ['Threadlab_Stitches'],
    mannequinMeshKeywords: ['Mannequin_Body'],
  },
};

const DEFAULT_MODEL_KEY: LibraryBlankKey = 'streetwear-set';
const BUILT_IN_MODELS = Object.assign(
  Object.fromEntries(LIBRARY_BLANKS.map(([id, label, category, source]) => [id, {
    id,
    label,
    category,
    detail: category,
    path: `./models/blank-library/${id}.glb`,
    thumbnail: `./models/blank-library/thumbs/${id}.webp`,
    searchText: source,
    ...(id === 'zip-hoodie' && { editableMaterialNames: ['FABRIC 1_FRONT_1456'] }),
    ...(id === 'zip-and-pants' && { editableMaterialNames: ['FABRIC 1_FRONT_3630', 'Rib_1X1_486gsm_FRONT_3641'] }),
    ...(id === 'studio-shirt' && { editableMaterialNames: ['Material20586'] }),
    type: 'glb',
  } satisfies ModelSource])),
  LEGACY_MODELS,
) as Record<BuiltInModelKey, ModelSource>;

// Keep archived models loadable by saved projects, but omit them from every Library view.
const ARCHIVED_BLANK_KEYS = new Set<BuiltInModelKey>([
  'crewneck',
  'seamed-hoodie',
  'aiprintgenStreetwear',
  'utility-set',
  'hangerTee',
]);
const BROWSE_MODEL_KEYS = [
  ...LIBRARY_BLANKS.map(([key]) => key),
  ...Object.keys(LEGACY_MODELS) as LegacyModelKey[],
];

function isBuiltInModelKey(key: string): key is BuiltInModelKey {
  return Object.hasOwn(BUILT_IN_MODELS, key);
}

function getPrintBounds(meshes: THREE.Mesh[]) {
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    const slots: boolean[] = mesh.userData.printableSlots;
    if (slots.every(Boolean)) {
      bounds.expandByObject(mesh);
      continue;
    }
    const { index, groups } = mesh.geometry;
    for (const group of groups) {
      if (!slots[group.materialIndex ?? 0]) continue;
      for (let i = group.start; i < group.start + group.count; i++) {
        mesh.getVertexPosition(index ? index.getX(i) : i, point);
        bounds.expandByPoint(point.applyMatrix4(mesh.matrixWorld));
      }
    }
  }
  return bounds.isEmpty() ? null : bounds;
}

const GARMENT_SWATCHES = ['#171717', '#eeeae2', '#294f9f', '#6f7561', '#8c2f33', '#c88da5'];
const ARTWORK_SWATCHES = ['#ffffff', '#171717', '#ef4444', '#2365d8', '#d7ff52', '#ff2f92'];
const BACKDROP_SWATCHES = ['#ebe8e1', '#161715', '#d8d4ca', '#c9d9e5', '#e7d2cd'];
const FABRIC_OPTIONS: Record<FabricKind, { label: string; roughness: number; metalness: number }> = {
  linen: { label:'Linen', roughness:.95, metalness:0 },
  nylon: { label:'Nylon', roughness:.4, metalness:0 },
  wool: { label:'Wool', roughness:1, metalness:0 },
  canvas: { label:'Canvas', roughness:.98, metalness:0 },
  cotton: { label: 'Cotton', roughness: 0.9, metalness: 0 },
  polyester: { label: 'Polyester', roughness: 0.48, metalness: 0.015 },
  fleece: { label: 'Fleece', roughness: 0.97, metalness: 0 },
  denim: { label: 'Denim', roughness: 0.82, metalness: 0 },
  spandex: { label: 'Spandex', roughness: 0.34, metalness: 0.025 },
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function disposePrintMeshes(group: THREE.Group) {
  const textures = new Set<THREE.Texture>();
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if ('map' in material && material.map instanceof THREE.Texture) textures.add(material.map);
      if (material.userData.reliefTexture instanceof THREE.Texture) textures.add(material.userData.reliefTexture);
      material.dispose();
    });
  }
  group.clear();
  textures.forEach(texture => texture.dispose());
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
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke) {
    downloadBlob(blob, filename);
    return;
  }
  const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
  await invoke<string>('save_export', { filename, bytes });
}

function drawFabricPattern(context: CanvasRenderingContext2D, kind: FabricKind, strength: number) {
  context.save();
  context.globalAlpha = strength;
  context.lineWidth = 1;
  if (kind === 'cotton' || kind === 'canvas' || kind === 'linen') {
    context.strokeStyle = '#b9b9b9';
    for (let offset = 0; offset <= 256; offset += kind==='canvas'?12:kind==='linen'?15:8) {
      context.beginPath(); context.moveTo(offset, 0); context.lineTo(offset, 256); context.stroke();
      context.beginPath(); context.moveTo(0, offset); context.lineTo(256, offset); context.stroke();
    }
  } else if (kind === 'polyester' || kind === 'nylon') {
    context.strokeStyle = '#a7a7a7';
    for (let offset = -256; offset <= 256; offset += 9) {
      context.beginPath(); context.moveTo(offset, 0); context.lineTo(offset + 256, 256); context.stroke();
    }
  } else if (kind === 'fleece' || kind === 'wool') {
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

function preserveSwatchColor(material: THREE.MeshStandardMaterial) {
  material.toneMapped = false;
  material.vertexColors = false;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      const vec3 luminance = vec3(0.2126, 0.7152, 0.0722);
      float baseLuminance = max(dot(diffuseColor.rgb, luminance), 0.0001);
      float illumination = dot(totalDiffuse, luminance) / baseLuminance;
      float lightShape = smoothstep(0.15, 2.8, illumination);
      float facing = abs(dot(normal, normalize(vViewPosition)));
      float clothShade = 0.72 + 0.13 * facing + 0.15 * lightShape;
      float sheen = min(dot(totalSpecular, luminance) * 0.09, 0.035);
      // Keep fold and surface detail without letting the lights remap the selected hue.
      outgoingLight = diffuseColor.rgb * (clothShade + sheen);
      #include <opaque_fragment>
    `);
  };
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

function isRepeatPrint(explicit: unknown, url: string, name: string) {
  if (typeof explicit === 'boolean') return explicit;
  // Older saves did not store a texture mode. Built-in repeat prints used the
  // pattern name and an embedded PNG, while surface uploads used a filename.
  return url.startsWith('data:image/png;') && PATTERNS.some(pattern => pattern !== 'Solid' && pattern === name);
}

function readArticleLooks(raw: unknown): ArticleLooks {
  if (!raw || typeof raw !== 'object') return {};
  const looks: ArticleLooks = {};
  for (const key of Object.keys(ARTICLE_NAMES) as Article[]) {
    const candidate = (raw as ArticleLooks)[key];
    if (!candidate || typeof candidate !== 'object') continue;
    const look: Partial<FabricLook> = {};
    if (validHex(candidate.garmentColor)) look.garmentColor = candidate.garmentColor;
    if (typeof candidate.garmentTextureUrl === 'string' && (!candidate.garmentTextureUrl || candidate.garmentTextureUrl.startsWith('data:image/'))) look.garmentTextureUrl = candidate.garmentTextureUrl;
    if (typeof candidate.garmentTextureName === 'string') look.garmentTextureName = candidate.garmentTextureName;
    if (typeof candidate.repeatPrint === 'boolean') look.repeatPrint = candidate.repeatPrint;
    if (typeof candidate.textureScale === 'number' && inside(candidate.textureScale,1,10)) look.textureScale = candidate.textureScale;
    if (candidate.primaryFabric && Object.hasOwn(FABRIC_OPTIONS, candidate.primaryFabric)) look.primaryFabric = candidate.primaryFabric;
    if (candidate.secondaryFabric && Object.hasOwn(FABRIC_OPTIONS, candidate.secondaryFabric)) look.secondaryFabric = candidate.secondaryFabric;
    if (typeof candidate.secondaryFabricPercent === 'number' && inside(candidate.secondaryFabricPercent,0,100)) look.secondaryFabricPercent = candidate.secondaryFabricPercent;
    looks[key] = look;
  }
  return looks;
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

const HoodieViewport = memo(function HoodieViewport({
  paused,
  studio,
  onParts,
  onCustomThumbnail,
  modelSource,
  baseLook,
  articleLooks,
  garmentScale,
  stitchColor,
  mannequinColor,
  artworks,
  activeArtworkId,
  viewSide,
  backdropColor,
  backdropImageUrl,
  transparentBackground,
  autoSpin,
  lightIntensity,
  fittingPreview,
  onArtworkChange,
  apiRef,
}: {
  paused: boolean;
  studio:StudioSettings;
  onParts:(parts:GarmentPart[])=>void;
  onCustomThumbnail:(path: string, thumbnail: string)=>void;
  modelSource: ModelSource;
  baseLook: FabricLook;
  articleLooks: ArticleLooks;
  garmentScale: number;
  stitchColor: string;
  mannequinColor: string;
  artworks: Artwork[];
  activeArtworkId: string | null;
  viewSide: GarmentSide;
  backdropColor: string;
  backdropImageUrl: string;
  transparentBackground: boolean;
  autoSpin: boolean;
  lightIntensity: number;
  fittingPreview: FittingPreview;
  onArtworkChange: (id: string, update: Partial<Artwork>) => void;
  apiRef: React.MutableRefObject<ViewportApi | null>;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const renderDirty = useRef(true);
  const requestPreview = useRef<(() => void) | null>(null);
  const invalidatePreview = useCallback(() => {
    renderDirty.current = true;
    requestPreview.current?.();
  }, []);

  useLayoutEffect(() => {
    pausedRef.current = paused;
    invalidatePreview();
  });
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelContainerRef = useRef<THREE.Group | null>(null);
  const garmentRootRef = useRef<THREE.Group | null>(null);
  const artworkGroupRef = useRef<THREE.Group | null>(null);
  const floorRef = useRef<THREE.Mesh | null>(null);
  const fittingPreviewRef = useRef<THREE.Group | null>(null);
  const fittingFrameRef = useRef<THREE.Group | null>(null);
  const garmentMaterialsRef = useRef<{ material: THREE.MeshStandardMaterial; article?: Article }[]>([]);
  const stitchMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const mannequinMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const garmentMeshesRef = useRef<THREE.Mesh[]>([]);
  const garmentBoundsRef = useRef<THREE.Box3 | null>(null);
  const spinRef = useRef(autoSpin);
  const sideRef = useRef(viewSide);
  const placementAngleRef = useRef<number | null>(null);
  const garmentScaleRef = useRef(garmentScale);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const [modelReadyVersion, setModelReadyVersion] = useState(0);
  const [status, setStatus] = useState('Preparing garment');
  const [error, setError] = useState('');

  const activeArtwork = artworks.find((artwork) => artwork.id === activeArtworkId) ?? null;
  const artworkControlRef = useRef<HTMLDivElement>(null);
  const selectedPrintRef = useRef<string | null>(null);
  const fabricDepthRef = useRef<FabricPrintDepth | null>(null);
  const studioRef=useRef(studio);
  const latestArtworks=useRef(artworks);
  const printUniforms=useRef(new Map<string,PrintUniforms>());
  const projectionScale=(height:number)=>{
    const baseScale=garmentRootRef.current?.userData.baseScale;
    const metric=Boolean(modelSource.fittedBase&&(typeof baseScale==='number')&&baseScale>0);
    return { unitsPerMm:metric?baseScale/1000:Math.max(.001,height)/680, estimated:!metric };
  };
  const updatePrintUniforms=()=>{
    const bounds=garmentBoundsRef.current;if(!bounds)return;
    const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
    for(const art of latestArtworks.current){const u=printUniforms.current.get(art.id);if(!u)continue;
      const allowedZones = getModelPrintZones(modelSource);
      const zone = art.zone && allowedZones.includes(art.zone) ? art.zone : 'whole';
      const yAt = (fraction: number) => bounds.min.y + size.y * fraction;
      let cx = center.x, lo = bounds.min.y, hi = bounds.max.y, xlo = bounds.min.x, xhi = bounds.max.x;
      const isSet = modelSource.category === 'Sets';
      if(zone==='leftSleeve'||zone==='rightSleeve'){const sign=zone==='leftSleeve'?-1:1;cx+=sign*size.x*.38;xlo=cx-size.x*.17;xhi=cx+size.x*.17;lo=yAt(isSet ? .48 : .35);}
      if(zone==='leftLeg'||zone==='rightLeg'){const sign=zone==='leftLeg'?-1:1;cx+=sign*size.x*.21;xlo=cx-size.x*.22;xhi=cx+size.x*.22;hi=yAt(modelSource.category === 'Bottoms' ? .82 : .49);}
      if(zone==='hood')lo=yAt(.77);
      if(zone==='torso'){lo=yAt(isSet ? .49 : .17);hi=yAt(isSet ? .82 : .87);xlo=center.x-size.x*.3;xhi=center.x+size.x*.3;}
      const angle=art.x*Math.PI/180;
      const {unitsPerMm}=projectionScale(size.y);
      const placed=art.embroidery;
      const height=placed?placed.height*unitsPerMm:size.y*(art.frameSpan??.24)*art.scale;
      const across=(placed?.placement.x??0)*unitsPerMm;
      u.printCenter.value.set(cx+Math.cos(angle)*across,
        center.y+(placed?placed.placement.y*unitsPerMm:art.y/100*size.y*.5),center.z-Math.sin(angle)*across);
      u.printPlacement.value.set(angle,height*art.aspect,height);
      u.printRotation.value=art.rotation*Math.PI/180;u.printMirror.value=art.mirror?-1:1;u.printRepeat.value=art.repeat??1;u.printClip.value.set(xlo,xhi,lo,hi);
      u.printReliefScale.value=placed?THREAD_RELIEF_RANGE_MM*unitsPerMm*.62:0;
      u.printLift.value=placed?Math.max(.17,(placed.loft??.34)*.62)*unitsPerMm:0;
      u.printBaseLift.value=placed?.34*.62*unitsPerMm:0;
    }
  };
  useEffect(()=>{studioRef.current=studio;},[studio]);
  useEffect(()=>{latestArtworks.current=artworks;},[artworks]);
  useEffect(() => {
    placementAngleRef.current = activeArtwork ? -activeArtwork.x * Math.PI / 180 : null;
    selectedPrintRef.current = activeArtwork?.id ?? null;
    invalidatePreview();
  }, [activeArtwork?.x, activeArtwork?.id, invalidatePreview]);

  useEffect(() => { spinRef.current = autoSpin; invalidatePreview(); }, [autoSpin, invalidatePreview]);
  useEffect(() => { sideRef.current = viewSide; invalidatePreview(); }, [viewSide, invalidatePreview]);
  useEffect(() => { garmentScaleRef.current = garmentScale; }, [garmentScale]);
  useEffect(() => {
    if (keyLightRef.current) keyLightRef.current.intensity = lightIntensity;
  }, [lightIntensity]);

  useEffect(() => {
    const frame = fittingFrameRef.current;
    if (!frame || fittingPreview === 'none' || fittingPreview !== modelSource.fittedBase) return;
    let active = true;
    let preview: THREE.Group | undefined;
    const dispose = (root: THREE.Group) => root.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (Array.isArray(child.material) ? child.material : [child.material]).forEach(material => material.dispose());
    });
    createFittingBody(fittingPreview, mannequinColor).then(body => {
      if (!active) { dispose(body); return; }
      preview = body;
      frame.add(body);
      fittingPreviewRef.current = body;
      invalidatePreview();
    }).catch(() => { if (active) setError(`The ${fittingPreview} fitting body could not be loaded.`); });
    return () => {
      active = false;
      if (preview) {
        preview.removeFromParent();
        dispose(preview);
        if (fittingPreviewRef.current === preview) fittingPreviewRef.current = null;
      }
    };
  }, [fittingPreview, mannequinColor, modelSource.fittedBase, modelSource.path, modelReadyVersion]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let disposed = false;
    let frame = 0;
    let interruptRecording: (() => void) | undefined;
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    const cameraDistance = modelSource.fittedBase ? 5.35 : 4.6;
    const frameHeight = cameraDistance * Math.tan(THREE.MathUtils.degToRad(modelSource.hoodie?19.2:18));
    const focusY=modelSource.hoodie?-.12:.1;
    camera.position.set(0, focusY, cameraDistance);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      queueMicrotask(() => {
        if (disposed) return;
        setStatus('');
        setError('The 3D preview requires WebGL 2. Check hardware acceleration in your browser and reload.');
      });
      return () => {
        disposed = true;
        sceneRef.current = null;
        cameraRef.current = null;
      };
    }
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const gl = renderer.getContext();
    const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const softwareRenderer = /swiftshader|llvmpipe|software|basic render driver/i.test(
      String(gl.getParameter(rendererInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)),
    );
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
    controls.minZoom = cameraDistance / 7;
    const garmentMaxZoom = cameraDistance / 2.2;
    controls.maxZoom = garmentMaxZoom;
    controls.target.set(0, focusY, 0);
    controls.update();
    controls.saveState();
    controlsRef.current = controls;
    controls.addEventListener('change', invalidatePreview);

    scene.add(new THREE.HemisphereLight('#fffaf2', '#66717b', 2.7));
    const keyLight = new THREE.DirectionalLight('#ffffff', lightIntensity);
    keyLight.position.set(3.5, 5, 4);
    keyLight.castShadow = true;
    keyLight.shadow.bias = -.0001;
    keyLight.shadow.normalBias = .013;
    const previewShadowSize = softwareRenderer ? 512 : 1024;
    const setShadowSize = (size: number) => {
      if (keyLight.shadow.mapSize.x === size) return;
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
      keyLight.shadow.mapSize.set(size, size);
      renderer.shadowMap.needsUpdate = true;
    };
    setShadowSize(previewShadowSize);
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
    const fabricDepth = new FabricPrintDepth();
    fabricDepthRef.current = fabricDepth;
    const updatePrintDepth = () => {
      const bounds = garmentBoundsRef.current;
      if (bounds) fabricDepth.update(printUniforms.current, bounds, modelContainer, scene, renderer);
    };

    let exporting = false;
    const setFraming = (width: number, height: number) => {
      const aspect = Math.max(1, width) / Math.max(1, height);
      const halfWidth = Math.max(1.48, frameHeight * aspect);
      const halfHeight = halfWidth / aspect;
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
    };
    const viewportSize = new THREE.Vector2();
    const resize = () => {
      if (exporting) return;
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      if (!width || !height) return;
      const budget = softwareRenderer ? 360_000 : 900_000;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(budget / (width * height)));
      renderer.getSize(viewportSize);
      if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
      if (viewportSize.x !== width || viewportSize.y !== height) renderer.setSize(width, height, false);
      setFraming(width, height);
      invalidatePreview();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    resize();

    const printRay = new THREE.Raycaster();
    const referenceCenter = new THREE.Vector3(), referencePlacement = new THREE.Vector3();
    const forward = new THREE.Vector3(), right = new THREE.Vector3();
    const anchor = new THREE.Vector3(), sample = new THREE.Vector3();
    const screenCenter = new THREE.Vector2(), screenRight = new THREE.Vector2(), screenTop = new THREE.Vector2();
    let measuredPrint: PrintUniforms | undefined;
    let surfaceDepth = 0;
    const projectToScreen = (across: number, up: number, point: THREE.Vector2) => {
      sample.copy(anchor).addScaledVector(right, across);
      sample.y += up;
      sample.applyMatrix4(modelContainer.matrixWorld).project(camera);
      point.set((sample.x + 1) * mount.clientWidth / 2, (1 - sample.y) * mount.clientHeight / 2);
    };
    const positionArtworkControl = () => {
      const control = artworkControlRef.current;
      if (!control) return;
      const uniforms = printUniforms.current.get(selectedPrintRef.current ?? '');
      const bounds = garmentBoundsRef.current;
      if (!uniforms || !bounds) { control.style.visibility = 'hidden'; return; }
      const center = uniforms.printCenter.value;
      const { x: angle, y: width, z: height } = uniforms.printPlacement.value;
      forward.set(Math.sin(angle), 0, Math.cos(angle));
      right.set(Math.cos(angle), 0, -Math.sin(angle));
      if (measuredPrint !== uniforms || !referenceCenter.equals(center) || referencePlacement.x !== angle) {
        measuredPrint = uniforms;
        referenceCenter.copy(center);
        referencePlacement.copy(uniforms.printPlacement.value);
        const reach = bounds.min.distanceTo(bounds.max) + .2;
        printRay.set(sample.copy(center).addScaledVector(forward, reach).applyMatrix4(modelContainer.matrixWorld),
          new THREE.Vector3().copy(forward).negate().transformDirection(modelContainer.matrixWorld));
        printRay.far = reach;
        const hit = printRay.intersectObjects(garmentMeshesRef.current.filter(mesh => mesh.visible), false)[0];
        surfaceDepth = hit ? modelContainer.worldToLocal(sample.copy(hit.point)).sub(center).dot(forward) : 0;
      }
      anchor.copy(center).addScaledVector(forward, surfaceDepth);
      projectToScreen(0, 0, screenCenter);
      const rotation = uniforms.printRotation.value;
      const cosine = Math.cos(rotation), sine = Math.sin(rotation);
      projectToScreen(cosine * width / 2, sine * width / 2, screenRight);
      projectToScreen(-sine * height / 2, cosine * height / 2, screenTop);
      const screenAngle = Math.atan2(screenRight.y - screenCenter.y, screenRight.x - screenCenter.x);
      control.style.left = `${screenCenter.x}px`;
      control.style.top = `${screenCenter.y}px`;
      control.style.width = `${Math.max(12, 2 * screenCenter.distanceTo(screenRight))}px`;
      control.style.height = `${Math.max(12, 2 * screenCenter.distanceTo(screenTop))}px`;
      control.style.transform = `translate(-50%, -50%) rotate(${screenAngle}rad)`;
      control.style.visibility = 'visible';
    };

    const scheduleFrame = () => {
      if (!frame && !disposed && !exporting && !pausedRef.current && !document.hidden) {
        frame = requestAnimationFrame(animate);
      }
    };
    const animate = (now: number) => {
      frame = 0;
      if (exporting || pausedRef.current || document.hidden) {
        lastFrame = 0;
        return;
      }
      const elapsed = lastFrame ? now - lastFrame : 16.67;
      if (softwareRenderer && lastFrame && elapsed < 31) {
        scheduleFrame();
        return;
      }
      const step = Math.min(elapsed, 50) / 16.67;
      lastFrame = now;

      const target = placementAngleRef.current ?? -THREE.MathUtils.degToRad(SIDE_ANGLE[sideRef.current]);
      if (spinRef.current) {
        modelContainer.rotation.y += 0.008 * step;
        renderDirty.current = true;
      } else {
        const difference = Math.atan2(Math.sin(target - modelContainer.rotation.y), Math.cos(target - modelContainer.rotation.y));
        if (Math.abs(difference) > 0.001) {
          modelContainer.rotation.y += difference * (1 - Math.pow(.91, step));
          renderDirty.current = true;
        }
      }
      const orbitMoved = controls.update();
      const angleDelta = Math.abs(modelContainer.rotation.y - shadowAngle);
      const turning = spinRef.current || Math.abs(Math.sin((target - modelContainer.rotation.y) / 2)) > .0005;
      if (angleDelta > .001 && (!turning || now - lastShadow >= 66)) {
        shadowAngle = modelContainer.rotation.y;
        lastShadow = now;
        renderer.shadowMap.needsUpdate = true;
      }
      if (renderDirty.current) {
        renderDirty.current = false;
        updatePrintDepth();
        renderer.render(scene, camera);
        positionArtworkControl();
      }
      if (turning || orbitMoved) scheduleFrame();
      else if (!frame) lastFrame = 0;
    };
    let lastFrame = 0;
    let lastShadow = 0;
    let shadowAngle = 0;
    requestPreview.current = scheduleFrame;
    document.addEventListener('visibilitychange', invalidatePreview);
    scheduleFrame();

    const beginExport = (resolution: number) => {
      if (!garmentRootRef.current) throw new Error('Wait for the garment to load.');
      if (exporting) throw new Error('Wait for the current export to finish.');
      updatePrintDepth();
      exporting = true;
      renderer.shadowMap.autoUpdate = true;
      setShadowSize(2048);
      const portrait = mount.clientWidth < mount.clientHeight;
      const longEdge = Math.round(resolution * 16 / 9 / 2) * 2;
      const width = portrait ? resolution : longEdge;
      const height = portrait ? longEdge : resolution;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      setFraming(width, height);
      return () => {
        exporting = false;
        renderer.shadowMap.autoUpdate = false;
        setShadowSize(previewShadowSize);
        resize();
        renderer.render(scene, camera);
      };
    };
    const begin4K = () => beginExport(2160);
    const captureGarment = (sides: GarmentSide[], includeArtwork: boolean) => {
      const bounds = garmentBoundsRef.current, root = garmentRootRef.current;
      if (!root || !bounds) throw Error('Wait for the garment to load.');
      if (exporting) throw Error('Wait for the current export to finish.');
      const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
      const members: THREE.Object3D[] = [floor];
      if (fittingPreviewRef.current) members.push(fittingPreviewRef.current);
      root.traverse(object => {
        if (object instanceof THREE.Mesh && object.userData.partKind === 'mannequin') members.push(object);
      });
      if (!includeArtwork) members.push(artworkGroup);
      const visibility = members.map(object => object.visible);
      const background = scene.background, fog = scene.fog, alpha = renderer.getClearAlpha();
      const rotation = modelContainer.rotation.y, ratio = renderer.getPixelRatio();
      const captureCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 100);
      exporting = true;
      renderer.shadowMap.autoUpdate = true;
      try {
        updatePrintDepth();
        for (const member of members) member.visible = false;
        scene.background = null;
        scene.fog = null;
        renderer.setClearAlpha(0);
        renderer.setPixelRatio(1);
        renderer.setSize(1024, 1024, false);
        return sides.map(side => {
          const width = side === 'front' || side === 'back' ? size.x : size.z;
          const span = 1.08 * Math.max(width, size.y);
          const extent = span / 2;
          modelContainer.rotation.y = -THREE.MathUtils.degToRad(SIDE_ANGLE[side]);
          modelContainer.updateMatrixWorld(true);
          const target = modelContainer.localToWorld(center.clone());
          captureCamera.left = captureCamera.bottom = -extent;
          captureCamera.right = captureCamera.top = extent;
          captureCamera.position.copy(target).add(new THREE.Vector3(0, 0, 6 + size.length()));
          captureCamera.lookAt(target);
          captureCamera.updateProjectionMatrix();
          renderer.render(scene, captureCamera);
          return { url: renderer.domElement.toDataURL('image/png'), side, span: span / Math.max(.001, size.y) };
        });
      } finally {
        for (const [index, member] of members.entries()) member.visible = visibility[index];
        scene.background = background;
        scene.fog = fog;
        renderer.setClearAlpha(alpha);
        modelContainer.rotation.y = rotation;
        exporting = false;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
        renderer.setPixelRatio(ratio);
        resize();
        renderer.render(scene, camera);
      }
    };
    apiRef.current = {
      async garmentGuide(side) {
        return captureGarment([side], false)[0];
      },
      async garmentViews() {
        const [front, back, side] = captureGarment(['front', 'back', 'left'], true);
        return { front: front.url, back: back.url, side: side.url };
      },
      decorationSpecs() {
        const bounds=garmentBoundsRef.current;
        if(!bounds)throw Error('Wait for the garment to load.');
        updatePrintUniforms();
        const center=bounds.getCenter(new THREE.Vector3());
        const {unitsPerMm,estimated}=projectionScale(bounds.max.y-bounds.min.y);
        return latestArtworks.current.flatMap((art):DecorationSpec[]=>{
          const uniforms=printUniforms.current.get(art.id);
          if(art.hidden||art.opacity<=0||!uniforms)return [];
          const {y:width,z:height}=uniforms.printPlacement.value;
          const common={name:art.name,upMm:(uniforms.printCenter.value.y-center.y)/unitsPerMm,angle:art.x,rotation:art.rotation,estimated};
          if(art.embroidery){
            const {placement,stitches,threads,sewnWidth,sewnHeight}=art.embroidery;
            return [{...common,method:'Embroidery',position:`${placement.position} · ${placement.side}`,
              widthMm:sewnWidth,heightMm:sewnHeight,acrossMm:placement.x,stitches,threads}];
          }
          return [{...common,method:'Print',position:PRINT_ZONES[art.zone??'whole'],widthMm:width/unitsPerMm,
            heightMm:height/unitsPerMm,repeat:art.repeat}];
        });
      },
      focusDecoration(id) {
        const print=printUniforms.current.get(id);
        if(!print)return false;
        const {x:angle,y:width,z:height}=print.printPlacement.value;
        modelContainer.rotation.y=-angle;
        modelContainer.updateMatrixWorld(true);
        const center=modelContainer.localToWorld(print.printCenter.value.clone());
        const ray=new THREE.Raycaster(center.clone().add(new THREE.Vector3(0,0,7)),new THREE.Vector3(0,0,-1),0,10);
        const anchor=ray.intersectObjects(garmentMeshesRef.current.filter(mesh=>mesh.visible),false)[0]?.point??center;
        controls.reset();
        controls.enablePan=true;
        controls.maxZoom=18;
        controls.target.copy(anchor);
        camera.position.copy(anchor).add(new THREE.Vector3(0,0,cameraDistance));
        camera.zoom=clamp(Math.min((camera.right-camera.left)*.55/width,(camera.top-camera.bottom)*.53/height),1.3,18);
        camera.updateProjectionMatrix();controls.update();
        return true;
      },
      async exportModel(filename) {
        const root=garmentRootRef.current;
        if(!root || !garmentMeshesRef.current.length)throw Error('Wait for the garment to load.');
        const fittingBody = fittingPreviewRef.current;
        const wasVisible = fittingBody?.visible;
        if (fittingBody) fittingBody.visible = false;
        try {
          const result = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
          await saveExportBlob(new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' }), filename);
        } finally {
          if (fittingBody) fittingBody.visible = wasVisible ?? true;
        }
      },
      async exportViews(filename) {
        const restore=begin4K();const rotation=modelContainer.rotation.y;
        try {
          const canvas=document.createElement('canvas');canvas.width=3840;canvas.height=2160;
          const ctx=canvas.getContext('2d')!;renderer.setSize(1920,2160,false);setFraming(1920,2160);
          for(let i=0;i<2;i++){modelContainer.rotation.y=i*Math.PI;renderer.render(scene,camera);ctx.drawImage(renderer.domElement,i*1920,0);}
          const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed')),'image/png'));
          await saveExportBlob(blob,filename);
        } finally{modelContainer.rotation.y=rotation;restore();}
      },
      async exportFrames(filename) {
        const restore=begin4K();const rotation=modelContainer.rotation.y;const frames:{name:string;blob:Blob}[]=[];
        const count=studioRef.current.fps*studioRef.current.duration;
        try {
          for(let i=0;i<count;i++){
            setStatus(`Rendering PNG frame ${i+1} / ${count}`);
            modelContainer.rotation.y=rotation+Math.PI*2*i/count;renderer.render(scene,camera);
            const blob=await new Promise<Blob>((resolve,reject)=>renderer.domElement.toBlob(b=>b?resolve(b):reject(Error('Frame encoding failed')),'image/png'));
            frames.push({name:`rotation-${String(i+1).padStart(4,'0')}.png`,blob});
            await new Promise<void>(r=>requestAnimationFrame(()=>r()));
          }
          frames.push({name:'rotation-timing.json',blob:new Blob([JSON.stringify({fps:studioRef.current.fps,frames:count,width:renderer.domElement.width,height:renderer.domElement.height})])});
          await saveExportBlob(await zipFiles(frames),filename);
        }finally{setStatus('');modelContainer.rotation.y=rotation;restore();}
      },
      async snapshot() {
        if (!garmentRootRef.current) throw new Error('Wait for the garment to load.');
        updatePrintDepth();
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      },
      async exportPng(filename) {
        if (!garmentRootRef.current) throw new Error('Wait for the garment to load.');
        const restore = begin4K();
        try {
          if (!spinRef.current) {
            modelContainer.rotation.y = placementAngleRef.current ?? -THREE.MathUtils.degToRad(SIDE_ANGLE[sideRef.current]);
            modelContainer.updateMatrixWorld(true);
          }
          updatePrintDepth();
          renderer.render(scene, camera);
          const blob = await new Promise<Blob>((resolve, reject) => {
            renderer.domElement.toBlob((result) => result ? resolve(result) : reject(new Error('The PNG could not be encoded.')), 'image/png');
          });
          await saveExportBlob(blob, filename);
        } finally {
          restore();
        }
      },
      async exportAnimatedPng(filename) {
        const { fps, duration, rotationResolution } = studioRef.current;
        const restore = beginExport(rotationResolution);
        const canvas = renderer.domElement;
        const frameCount = fps * duration;
        const animation = createAnimation(canvas.width, canvas.height, frameCount, fps);
        const previousRotation = modelContainer.rotation.y;
        const previousControlsEnabled = controls.enabled;
        controls.enabled = false;
        spinRef.current = false;
        try {
          for (let index = 0; index < frameCount; index++) {
            if (disposed) throw new Error('Capture ended when the garment view changed.');
            setStatus(`Rendering animated PNG ${index + 1} / ${frameCount}`);
            modelContainer.rotation.y = previousRotation + (Math.PI * 2 * index) / frameCount;
            renderer.render(scene, camera);
            const png = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG frame encoding failed.')), 'image/png');
            });
            await animation.add(png);
          }
          if (disposed) throw new Error('Capture ended when the garment view changed.');
        } finally {
          if (!disposed) {
            setStatus('');
            modelContainer.rotation.y = previousRotation;
            controls.enabled = previousControlsEnabled;
            restore();
          }
        }
        await saveExportBlob(animation.finish(), filename);
      },
      async recordRotation(filenameStem) {
        const canvas = renderer.domElement;
        const { fps, duration, rotationResolution } = studioRef.current;
        const restore = beginExport(rotationResolution);
        const bitrate = Math.round(12_000_000 * (rotationResolution / 1080) ** 2 * Math.max(1, fps / 30));
        const previousRotation = modelContainer.rotation.y;
        const previousControlsEnabled = controls.enabled;
        controls.enabled = false;
        spinRef.current = false;

        const record = async (mimeType?: string) => {
          let stream: MediaStream | undefined;
          let recorder: MediaRecorder | undefined;
          let animationFrame = 0;
          let timer = 0;
          let onVisibilityChange: (() => void) | undefined;
          try {
            stream = canvas.captureStream(0);
            let track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
            if (typeof track?.requestFrame !== 'function') {
              stream.getTracks().forEach(item => item.stop());
              stream = canvas.captureStream(fps);
              track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
            }
            const capture = new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond: bitrate,
            });
            recorder = capture;
            const chunks: Blob[] = [];
            return await new Promise<Blob>((resolve, reject) => {
              interruptRecording = () => reject(new Error('Recording ended when the garment view changed.'));
              onVisibilityChange = () => {
                if (document.hidden) reject(new Error('Keep the studio tab open while recording the video.'));
              };
              document.addEventListener('visibilitychange', onVisibilityChange);
              capture.ondataavailable = ({ data }) => {
                if (data.size > 0) chunks.push(data);
              };
              capture.onerror = () => reject(new Error('The browser could not encode the rotation video.'));
              capture.onstop = () => {
                if (!chunks.length) reject(new Error('The browser did not produce a video file.'));
                else resolve(new Blob(chunks, { type: chunks[0].type || capture.mimeType || mimeType || 'video/webm' }));
              };
              capture.start();
              const start = performance.now();
              const frameCount = fps * duration;
              let lastFrame = -1;
              const renderFrame = (now: number) => {
                try {
                  const elapsed = now - start;
                  if (elapsed >= duration * 1000) {
                    capture.stop();
                    return;
                  }
                  const index = Math.floor(elapsed * fps / 1000);
                  if (index > lastFrame) {
                    modelContainer.rotation.y = previousRotation + (Math.PI * 2 * index) / frameCount;
                    renderer.render(scene, camera);
                    track?.requestFrame?.();
                    lastFrame = index;
                  }
                  animationFrame = requestAnimationFrame(renderFrame);
                } catch (reason) {
                  reject(reason);
                }
              };
              timer = window.setTimeout(() => reject(new Error('The browser timed out while saving the rotation video.')), duration * 1000 + 10_000);
              renderFrame(start);
            });
          } finally {
            cancelAnimationFrame(animationFrame);
            window.clearTimeout(timer);
            if (onVisibilityChange) document.removeEventListener('visibilitychange', onVisibilityChange);
            interruptRecording = undefined;
            if (recorder && recorder.state !== 'inactive') recorder.stop();
            stream?.getTracks().forEach(track => track.stop());
          }
        };

        try {
          let encoded: Blob | undefined;
          try {
            encoded = await encodeRotationVideo(canvas, fps, duration, bitrate, (index, count) => {
              if (disposed) throw new Error('Capture ended when the garment view changed.');
              setStatus(`Rendering video ${index + 1} / ${count}`);
              modelContainer.rotation.y = previousRotation + (Math.PI * 2 * index) / count;
              renderer.render(scene, camera);
            });
          } catch (reason) {
            if (disposed || typeof MediaRecorder === 'undefined') throw reason;
            setStatus('Recording with the browser video encoder');
          }
          if (disposed) throw new Error('Capture ended when the garment view changed.');
          if (encoded) {
            await saveExportBlob(encoded, `${filenameStem}.webm`);
            return;
          }
          if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
            throw new Error('Video recording is unavailable in this browser. Use the animated PNG export.');
          }

          const formats = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm;codecs=vp9']
            .filter(type => MediaRecorder.isTypeSupported(type));
          let lastError: unknown;
          for (const format of formats.length ? formats : [undefined]) {
            let video: Blob;
            try {
              video = await record(format);
            } catch (reason) {
              if (disposed || document.hidden) throw reason;
              lastError = reason;
              continue;
            }
            const extension = video.type.startsWith('video/mp4') ? 'mp4' : 'webm';
            await saveExportBlob(video, `${filenameStem}.${extension}`);
            return;
          }
          throw lastError;
        } finally {
          if (!disposed) {
            setStatus('');
            modelContainer.rotation.y = previousRotation;
            controls.enabled = previousControlsEnabled;
            restore();
          }
        }
      },
      resetCamera(keepZoom) {
        const zoom = keepZoom ? Math.min(camera.zoom,garmentMaxZoom) : 1;
        controls.reset();
        controls.maxZoom=garmentMaxZoom;
        controls.enablePan=false;
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
        controls.update();
        invalidatePreview();
      },
    };

    const prepareMaterial = (material: THREE.Material, article?: Article) => {
      const next = material instanceof THREE.MeshStandardMaterial
        ? material.clone()
        : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
      // Library blanks are solid cloth. Some source models use blended
      // fabric or alpha cutouts that no longer match an applied fabric map.
      if (modelSource.id !== 'custom') {
        next.transparent = false;
        next.opacity = 1;
        next.alphaTest = 0;
        next.alphaMap = null;
        next.depthWrite = true;
        next.side = THREE.DoubleSide;
        if (next instanceof THREE.MeshPhysicalMaterial) next.transmission = 0;
      }
      preserveSwatchColor(next);
      next.userData.originalMap = next.map;
      next.color.set(baseLook.garmentColor);
      next.roughness = Math.max(next.roughness ?? 0.78, 0.65);
      next.metalness = Math.min(next.metalness ?? 0, 0.08);
      if (article) next.userData.threadlabArticle = article;
      garmentMaterialsRef.current.push({ material: next, article });
      return next;
    };

    const prepareStitchMaterial = (material: THREE.Material) => {
      // Thread is physical geometry, so it should respond to the same studio
      // light as the garment. The former unlit material looked like bright
      // paint floating over the mannequin.
      const next = new THREE.MeshStandardMaterial({
        color: stitchColor,
        side: material.side,
        alphaTest: material.alphaTest,
        transparent: material.transparent,
        opacity: material.opacity,
        depthTest: material.depthTest,
        depthWrite: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        roughness: .78,
        metalness: 0,
        toneMapped: false,
        vertexColors: false,
      });
      next.name = material.name;
      preserveSwatchColor(next);
      stitchMaterialsRef.current.push(next);
      return next;
    };

    const prepareMannequinMaterial = (material: THREE.Material) => {
      const next = material instanceof THREE.MeshStandardMaterial
        ? material.clone()
        : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
      next.map = null;
      next.color.set(mannequinColor);
      next.vertexColors = false;
      next.roughness = 0.82;
      next.metalness = 0;
      preserveSwatchColor(next);
      mannequinMaterialsRef.current.push(next);
      return next;
    };

    const isEditableGarmentMaterial = (mesh: THREE.Mesh, material: THREE.Material) => {
      if (material.opacity <= 0 ||
        /^(Threadlab_Hardware|Trim_Hardware|Dritz_Hook|\d+_Dritz_Hook|Ornament_|Stopper|slider$|buttons$|Zipper$|zincir$|label_FRONT)/i.test(material.name)) return false;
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

    // Embedded material identities also apply when the standalone GLB is imported.
    const isStitchMaterial = (material: THREE.Material) => /^(Threadlab_Stitches|CLEAN_SNOW_WHITE_STITCH_ONLY)(\.\d+)?$/i.test(material.name) || (modelSource.stitchMaterialNames?.some((name) => material.name.toLowerCase() === name.toLowerCase()) ?? false);
    const isMannequinMaterial = (material: THREE.Material) => /^Threadlab_Mannequin(?:\.\d+)?$/i.test(material.name);
    const isMannequinMesh = (mesh: THREE.Mesh) => /^Mannequin_Body/i.test(mesh.name) || (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).every(isMannequinMaterial) || (modelSource.mannequinMeshKeywords?.some((keyword) => mesh.name.toLowerCase().includes(keyword.toLowerCase())) ?? false);

    const load = async () => {
      setStatus(`Loading ${modelSource.label.toLowerCase()} model`);
      setError('');
      garmentMaterialsRef.current = [];
      stitchMaterialsRef.current = [];
      mannequinMaterialsRef.current = [];
      garmentMeshesRef.current = [];
      try {
        let source: THREE.Group;
        if (modelSource.type === 'glb') {
          const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(modelSource.path);
          source = gltf.scene;
        } else {
          source = await new FBXLoader().loadAsync(modelSource.path);
        }

        if (modelSource.id === 'essential') {
          const loader = new THREE.TextureLoader();
          const [baseColor, normal, roughness, ao, metallic] = await Promise.all([
            loader.loadAsync('./models/low-poly-hoodie/textures/hudiLP_Mat_BaseColor.png'),
            loader.loadAsync('./models/low-poly-hoodie/textures/hudiLP_Mat_NormalOpenGL.png'),
            loader.loadAsync('./models/low-poly-hoodie/textures/hudiLP_Mat_Roughness.png'),
            loader.loadAsync('./models/low-poly-hoodie/textures/hudiLP_Mat_AO.png'),
            loader.loadAsync('./models/low-poly-hoodie/textures/hudiLP_Mat_Metallic.png'),
          ]);
          baseColor.colorSpace = THREE.SRGBColorSpace;
          source.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            child.material = new THREE.MeshStandardMaterial({
              color: baseLook.garmentColor,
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
        source.position.sub(center.applyAxisAngle(new THREE.Vector3(0, 1, 0), -baseOrientation.rotation.y));
        if (modelSource.fittedBase) {
          const fittingFrame = new THREE.Group();
          fittingFrame.position.copy(source.position);
          baseOrientation.add(fittingFrame);
          fittingFrameRef.current = fittingFrame;
        }
        const normalized = new THREE.Group();
        normalized.add(baseOrientation);
        normalized.userData.baseScale = 2.72 / Math.max(size.x, size.y, size.z);
        normalized.scale.setScalar(normalized.userData.baseScale * garmentScaleRef.current);
        normalized.scale.multiply(new THREE.Vector3(studioRef.current.width,studioRef.current.length,studioRef.current.depth));
        modelContainer.add(normalized);
        garmentRootRef.current = normalized;
        modelContainer.updateMatrixWorld(true);
        const articleBounds = new THREE.Box3().setFromObject(source);
        const articleHeight = articleBounds.max.y - articleBounds.min.y;

        source.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.castShadow = true;
          child.receiveShadow = true;
          let materials = Array.isArray(child.material) ? child.material : [child.material];
          const mannequin = isMannequinMesh(child);
          const editableMaterials = materials.filter(material => !mannequin
            && !isMannequinMaterial(material) && !isStitchMaterial(material)
            && isEditableGarmentMaterial(child, material));
          const split = editableMaterials.length === 1 && materials.length === 1
            ? splitArticleGeometry(modelSource.id, child, articleBounds.min.y, articleHeight)
            : undefined;
          if (split) materials = [materials[0], materials[0]];
          const articles = materials.map((material, slot) => {
            if (!editableMaterials.includes(material)) return undefined;
            const savedArticle = material.userData.threadlabArticle;
            return split?.[slot] ?? (Object.hasOwn(ARTICLE_NAMES, savedArticle) ? savedArticle as Article
              : namedArticle(modelSource.id, child.name, material.name));
          });
          child.userData.articles = [...new Set(articles.filter(Boolean))];
          if (editableMaterials.length) {
            garmentMeshesRef.current.push(child);
            child.layers.enable(PRINT_FABRIC_LAYER);
            child.userData.printableSlots = materials.map(material => editableMaterials.includes(material));
          }
          const prepared = materials.map((material, slot) => {
            if (mannequin || isMannequinMaterial(material)) return prepareMannequinMaterial(material);
            if (isStitchMaterial(material)) return prepareStitchMaterial(material);
            return editableMaterials.includes(material) ? prepareMaterial(material, articles[slot]) : material;
          });
          child.material = prepared.length === 1 ? prepared[0] : prepared;
          child.userData.partKind=mannequin?'mannequin':materials.some(isStitchMaterial)?'stitch':editableMaterials.length?'garment':'trim';
        });
        const parts:GarmentPart[]=[];
        source.traverse(child=>{if(child instanceof THREE.Mesh)parts.push({name:child.name,kind:child.userData.partKind,articles:child.userData.articles});});
        onParts(parts);

        const currentRotation = modelContainer.rotation.y;
        modelContainer.rotation.y = 0;
        modelContainer.updateMatrixWorld(true);
        garmentBoundsRef.current = getPrintBounds(garmentMeshesRef.current);
        if (garmentBoundsRef.current) {
          for (const mesh of garmentMeshesRef.current) writeRepeatPrintUV(mesh, garmentBoundsRef.current);
        }
        modelContainer.rotation.y = currentRotation;
        modelContainer.updateMatrixWorld(true);
        if (modelSource.id === 'custom') {
          try {
            renderer.render(scene, camera);
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 144;
            const sourceCanvas = renderer.domElement;
            const side = Math.min(sourceCanvas.width, sourceCanvas.height);
            const context = canvas.getContext('2d');
            if (context && side > 0) {
              context.drawImage(sourceCanvas, (sourceCanvas.width - side) / 2, (sourceCanvas.height - side) / 2,
                side, side, 0, 0, 144, 144);
              onCustomThumbnail(modelSource.path, canvas.toDataURL('image/webp', .82));
            }
          } catch (error) {
            console.warn('Could not capture the local garment thumbnail.', error);
          }
        }
        setModelReadyVersion((version) => version + 1);
        renderer.shadowMap.needsUpdate = true;
        invalidatePreview();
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
      document.removeEventListener('visibilitychange', invalidatePreview);
      requestPreview.current = null;
      interruptRecording?.();
      resizeObserver.disconnect();
      controls.removeEventListener('change', invalidatePreview);
      controls.dispose();
      fabricDepth.dispose();
      fabricDepthRef.current = null;
      disposePrintMeshes(artworkGroup);
      environmentTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
      });
      renderer.forceContextLoss();
      renderer.domElement.remove();
      apiRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      modelContainerRef.current = null;
      garmentRootRef.current = null;
      fittingFrameRef.current = null;
      artworkGroupRef.current = null;
      floorRef.current = null;
      garmentBoundsRef.current = null;
      garmentMaterialsRef.current = [];
      stitchMaterialsRef.current = [];
      mannequinMaterialsRef.current = [];
      garmentMeshesRef.current = [];
    };
  }, [modelSource.path, modelSource.id, modelSource.label, modelSource.type, modelSource.editableMaterialNames, modelSource.editableMeshKeywords, modelSource.excludedMeshPrefixes, modelSource.fittedBase, apiRef, onCustomThumbnail]);

  useEffect(() => {
    const root = garmentRootRef.current;
    const modelContainer = modelContainerRef.current;
    if (!root || !modelContainer || typeof root.userData.baseScale !== 'number') return;
    const scale=root.userData.baseScale*garmentScale;
    root.scale.set(scale*studio.width,scale*studio.length,scale*studio.depth);
    const savedRotation = modelContainer.rotation.y;
    modelContainer.rotation.y = 0;
    modelContainer.updateMatrixWorld(true);
    garmentBoundsRef.current = getPrintBounds(garmentMeshesRef.current);
    modelContainer.rotation.y = savedRotation;
    modelContainer.updateMatrixWorld(true);
    if (rendererRef.current) rendererRef.current.shadowMap.needsUpdate = true;
    setModelReadyVersion((version) => version + 1);
  }, [garmentScale,studio.width,studio.length,studio.depth,modelSource.path]);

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

    floor.visible = studio.shadows;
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
      invalidatePreview();
    });
    return () => {
      cancelled = true;
      backgroundTexture?.dispose();
    };
  }, [backdropColor, backdropImageUrl, transparentBackground, modelSource.path,studio.shadows]);

  useEffect(() => {
    const groups = new Map<Article | undefined, THREE.MeshStandardMaterial[]>();
    for (const { material, article } of garmentMaterialsRef.current) {
      const key = article && articleLooks[article] ? article : undefined;
      const group = groups.get(key);
      if (group) group.push(material);
      else groups.set(key, [material]);
    }
    let active = true;
    const surfaces = new Set<THREE.Texture>();
    for (const [article, materials] of groups) {
      const look = { ...baseLook, ...(article ? articleLooks[article] : undefined) };
      const { garmentColor, garmentTextureUrl, repeatPrint, textureScale, primaryFabric, secondaryFabric, secondaryFabricPercent } = look;
      const mix = secondaryFabricPercent / 100;
      const roughness = FABRIC_OPTIONS[primaryFabric].roughness * (1 - mix) + FABRIC_OPTIONS[secondaryFabric].roughness * mix;
      const metalness = FABRIC_OPTIONS[primaryFabric].metalness * (1 - mix) + FABRIC_OPTIONS[secondaryFabric].metalness * mix;
      const applySurface = (texture: THREE.Texture) => {
        if (!active) return texture.dispose();
        surfaces.add(texture);
        const angle = studio.weaveAngle * Math.PI / 180;
        if (repeatPrint) {
          // The horizontal seam must shift by whole tiles along both axes.
          const across = Math.round(textureScale * Math.cos(angle));
          const along = Math.round(textureScale * Math.sin(angle));
          texture.rotation = Math.atan2(along, across);
          texture.repeat.setScalar(Math.hypot(across, along));
        } else {
          texture.center.set(.5, .5);
          texture.rotation = angle;
        }
        for (const material of materials) {
          material.color.set(repeatPrint ? '#ffffff' : garmentColor);
          material.map = texture;
          material.roughness = studio.roughness < 0 ? roughness : studio.roughness;
          material.normalScale.setScalar(studio.surfaceStrength);
          if (!repeatPrint && studio.ribIndependent && /ribbing/i.test(material.name)) material.color.set(studio.ribColor);
          material.metalness = metalness;
          material.needsUpdate = true;
        }
        invalidatePreview();
      };
      if (!garmentTextureUrl) {
        const texture = createFabricTexture(primaryFabric, secondaryFabric, secondaryFabricPercent, textureScale);
        if (texture) applySurface(texture);
      } else {
        new THREE.TextureLoader().load(garmentTextureUrl, texture => {
          if (!active) return texture.dispose();
          texture.colorSpace = THREE.SRGBColorSpace;
          if (repeatPrint) {
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
            texture.channel = REPEAT_PRINT_UV_CHANNEL;
            texture.needsUpdate = true;
            applySurface(texture);
          } else {
            applySurface(grayscaleFabricTexture(texture, textureScale));
          }
        });
      }
    }
    return () => {
      active = false;
      for (const materials of groups.values()) {
        for (const material of materials) {
          if (material.map && surfaces.has(material.map)) material.map = null;
        }
      }
      surfaces.forEach(texture => texture.dispose());
    };
  }, [baseLook, articleLooks, modelReadyVersion,studio.weaveAngle,studio.roughness,studio.surfaceStrength,studio.ribIndependent,studio.ribColor]);

  useEffect(() => {
    stitchMaterialsRef.current.forEach((material) => {
      material.color.set(stitchColor);
      material.needsUpdate = true;
    });
  }, [stitchColor, modelReadyVersion]);

  useEffect(()=>{
    garmentRootRef.current?.traverse(o=>{
      if(!(o instanceof THREE.Mesh))return;
      o.visible=!studio.hiddenParts.includes(o.name)&&(o.userData.partKind!=='stitch'||studio.seamsVisible);
      if(o.userData.partKind==='stitch')for(const material of Array.isArray(o.material)?o.material:[o.material]){
        if(material instanceof THREE.MeshStandardMaterial)material.color.set(studio.seamColors[o.name]||stitchColor);
      }
    });
    if(rendererRef.current){rendererRef.current.toneMapping=THREE.ACESFilmicToneMapping;rendererRef.current.toneMappingExposure=1.18;rendererRef.current.shadowMap.enabled=studio.shadows;rendererRef.current.shadowMap.needsUpdate=true;}
    if(keyLightRef.current)keyLightRef.current.position.set(studio.lighting==='dramatic'?6:3.5,5,studio.lighting==='dramatic'?1:4);
  },[studio.hiddenParts,studio.seamColors,studio.seamsVisible,studio.lighting,studio.shadows,stitchColor,modelReadyVersion]);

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
    disposePrintMeshes(group);
    printUniforms.current.clear();
    let cancelled = false;
    fabricDepthRef.current?.invalidate();
    const loader = new THREE.TextureLoader();

    artworks.forEach((artwork, index) => {
      if (artwork.hidden) return;
      void (async()=>{
        let imageUrl=artwork.url,reliefUrl=artwork.embroidery?.relief;
        const design=artwork.embroidery?.design;
        if(!reliefUrl&&design){
          try{
            const pending=olderEmbroideryPreviews.get(design)??embroideryTexture(planEmbroidery(design));
            olderEmbroideryPreviews.set(design,pending);
            const preview=await pending;
            if(cancelled)return;
            imageUrl=URL.createObjectURL(preview.png);reliefUrl=preview.relief;
          }catch{olderEmbroideryPreviews.delete(design);}
        }
        const [decoded,profile]=await Promise.allSettled([loader.loadAsync(imageUrl),reliefUrl?loader.loadAsync(reliefUrl):Promise.resolve(null)]);
        if(imageUrl!==artwork.url)URL.revokeObjectURL(imageUrl);
        const relief=profile.status==='fulfilled'?profile.value:null;
        if(decoded.status==='rejected'){relief?.dispose();return;}
        const texture=decoded.value;
        if (cancelled || !artworkGroupRef.current) { texture.dispose();relief?.dispose();return; }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1;
        if(relief){relief.minFilter=THREE.LinearMipmapLinearFilter;relief.magFilter=THREE.LinearFilter;relief.anisotropy=texture.anisotropy;}
        const printTexture = artwork.colorize ? colorizeArtworkTexture(texture, artwork.tint) : texture;
        modelContainer.updateMatrixWorld(true);
        const toModel = modelContainer.matrixWorld.clone().invert();
        const uniforms = createPrintUniforms();
        printUniforms.current.set(artwork.id,uniforms);updatePrintUniforms();
        const opacity = latestArtworks.current.find(print => print.id === artwork.id)?.opacity ?? artwork.opacity;
        const stitchLayers=artwork.embroidery?.reliefLayered&&relief&&(artwork.embroidery.loft??0)>.7
          ? ['flat','raised'] as const : ['all'] as const;
        let hasSurface = false;
        for (const mesh of garmentMeshes) {
          if (!mesh.visible) continue;
          const local = new THREE.Matrix4().multiplyMatrices(toModel, mesh.matrixWorld);
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for(const layer of stitchLayers){
            const decalMaterials = materials.map((surface, slot) => mesh.userData.printableSlots[slot]
              ? makePrintMaterial(printTexture, surface, uniforms, local, opacity, artwork.embroidery?{relief,layer}:undefined)
              : new THREE.MeshBasicMaterial({ visible: false }));
            const decal = mesh.clone(false);
            decal.material = Array.isArray(mesh.material) ? decalMaterials : decalMaterials[0];
            decal.matrixAutoUpdate = false;
            decal.matrix.copy(local);
            decal.layers.disable(PRINT_FABRIC_LAYER);
            decal.castShadow = false;
            decal.receiveShadow = false;
            decal.userData.artworkId = artwork.id;
            decal.renderOrder = 10 + index + (layer==='raised'?.2:0);
            artworkGroupRef.current.add(decal);
          }
          hasSurface = true;
        }
        if (hasSurface) invalidatePreview();
        if (!hasSurface) {
          printTexture.dispose();
          relief?.dispose();
          printUniforms.current.delete(artwork.id);
        }
      })();
    });

    return () => {
      cancelled = true;
      disposePrintMeshes(group);
    };
  }, [JSON.stringify(artworks.map(a=>[a.id,a.url,a.hidden,a.tint,a.colorize,!!a.embroidery?.relief])), modelReadyVersion,studio.hiddenParts]);

  useEffect(()=>{
    updatePrintUniforms();
    artworkGroupRef.current?.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const print = artworks.find(item => item.id === object.userData.artworkId);
      if (print) (Array.isArray(object.material) ? object.material : [object.material])
        .forEach(material => { material.opacity = print.opacity; });
    });
  },[artworks]);

  const beginDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!activeArtwork || activeArtwork.locked) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const originalX = activeArtwork.x;
    const originalY = activeArtwork.y;
    const verticalUnitsPerPixel = 48 * activeArtwork.scale / Math.max(12, event.currentTarget.offsetHeight);
    const move = (moveEvent: PointerEvent) => {
      onArtworkChange(activeArtwork.id, {
        x: ((originalX + (moveEvent.clientX - startX) / 2.2 + 180) % 360 + 360) % 360 - 180,
        y: clamp(originalY - (moveEvent.clientY - startY) * verticalUnitsPerPixel, -100, 100),
      });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  const beginScale = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!activeArtwork || activeArtwork.locked) return;
    event.preventDefault();
    event.stopPropagation();
    const { clientX: startX, clientY: startY } = event;
    const originalScale = activeArtwork.scale;
    const box = artworkControlRef.current?.getBoundingClientRect();
    if (!box) return;
    const dx = startX - box.left - box.width / 2, dy = startY - box.top - box.height / 2;
    const lengthSq = Math.max(dx * dx + dy * dy, 36);
    const move = (moveEvent: PointerEvent) => {
      const stretch = ((moveEvent.clientX - startX) * dx + (moveEvent.clientY - startY) * dy) / lengthSq;
      onArtworkChange(activeArtwork.id, { scale: clamp(originalScale * (1 + stretch), 0.03, 3) });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  return (
    <div className={`viewport ${transparentBackground ? 'is-transparent' : ''}`} ref={mountRef} aria-label="Interactive 3D garment preview">
      {studio.grid&&<div className="centering-grid" aria-hidden="true"/>}
      {status && <div className="viewport-status"><span className="spinner" />{status}</div>}
      {error && <div className="viewport-error" role="alert">{error}</div>}
      {activeArtwork && !activeArtwork.hidden && !activeArtwork.locked && !autoSpin && (
        <div
          className="design-transform"
          ref={artworkControlRef}
          onPointerDown={beginDrag}
          style={{visibility:'hidden'}}
          aria-label="Drag selected artwork to reposition it"
        >
          <span className="transform-handle handle-nw" />
          <button type="button" className="transform-handle handle-se" onPointerDown={beginScale} aria-label="Drag to resize artwork" />
        </div>
      )}
      <div className="orbit-hint">{activeArtwork?'Drag the artwork to place it · Drag outside it to rotate':'Drag to rotate · Scroll to zoom'}</div>
    </div>
  );
});

export default function Home() {
  const stored=<T,>(key:string,fallback:T):T=>{
    if(typeof window==='undefined')return fallback;
    try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}
  };
  const [theme, setTheme] = useState<StudioTheme>(initialStudioTheme);
  const [activePanel,setActivePanel]=useState<StudioPanel>('library');
  const inspectorRef = useRef<HTMLElement>(null);
  const [artworkPreviewHost, setArtworkPreviewHost] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (inspectorRef.current) inspectorRef.current.scrollTop = 0;
  }, [activePanel]);
  const [patternEditorOpen,setPatternEditorOpen]=useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get('panel') !== 'pattern-seams') return;
    setActivePanel('production');
    productionRef.current?.openBuilder();
  }, []);
  const [showGuide,setShowGuide]=useState(false);
  const [studio,setStudio]=useState<StudioSettings>(DEFAULT_STUDIO);
  const [parts,setParts]=useState<GarmentPart[]>([]);
  const [busy,setBusy]=useState(false);
  const [favorites,setFavorites]=useState<string[]>(()=>stored('threadlab-favorites',[]));
  const [recent,setRecent]=useState<string[]>(()=>stored('threadlab-recent',[]));
  const [colorways,setColorways]=useState<Colorway[]>(()=>stored('threadlab-colorways',[]));
  const [colorwayName,setColorwayName]=useState('Colorway 1');
  const [recovery,setRecovery]=useState<Pick<RecoveryCopy,'savedAt'|'name'>>();
  const [construction,setConstruction] = useState<Construction>(DEFAULT_CONSTRUCTION);
  const [librarySearch,setLibrarySearch] = useState('');
  const [libraryCategory,setLibraryCategory] = useState<LibraryCategory>('All');
  const [modelKey, setModelKey] = useState<ModelKey>(DEFAULT_MODEL_KEY);
  const [customModel, setCustomModel] = useState<ModelSource | null>(null);
  const [savedGarments, setSavedGarments] = useState<SavedGarment[]>([]);
  const incomingGarments = useRef(new Map<string, SavedGarment>());
  useEffect(() => {
    let active = true;
    listSavedGarments().then(garments => {
      if (active) setSavedGarments(current => {
        const entries = new Map(garments.map(garment => [garment.id, garment]));
        for (const garment of current) entries.set(garment.id, garment);
        return [...entries.values()].sort((a, b) => b.createdAt - a.createdAt);
      });
    }).catch(error => {
      if (active) setSaveStatus(error instanceof Error ? error.message : 'Could not open the saved garment library.');
    });
    return () => { active = false; };
  }, []);
  const setCustomThumbnail = useCallback((path: string, thumbnail: string) => {
    setCustomModel(current => current?.path === path ? { ...current, thumbnail } : current);
    const incoming = incomingGarments.current.get(path);
    if (!incoming) return;
    incomingGarments.current.delete(path);
    const garment = { ...incoming, thumbnail };
    saveGarment(garment).then(() => {
      setSavedGarments(current => [garment, ...current.filter(item => item.id !== garment.id)]);
      setSaveStatus(`Saved ${garment.name} to the Library`);
    }).catch(error => setSaveStatus(error instanceof Error ? error.message : 'Could not save the garment to the Library.'));
  }, []);
  const [baseLook, setBaseLook] = useState<FabricLook>(() => ({
    garmentColor: '#171717', garmentTextureUrl: '', garmentTextureName: '', repeatPrint: false,
    textureScale: 3, primaryFabric: 'fleece',
    secondaryFabric: 'polyester', secondaryFabricPercent: 0,
  }));
  const [articleLooks, setArticleLooks] = useState<ArticleLooks>({});
  const [selectedArticle, setSelectedArticle] = useState<Article | ''>('');
  const articles = [...new Set(parts.flatMap(part => part.articles))];
  const article = articles.length > 1 && selectedArticle && articles.includes(selectedArticle) ? selectedArticle : '';
  const { garmentColor, garmentTextureUrl, garmentTextureName, repeatPrint, textureScale, primaryFabric,
    secondaryFabric, secondaryFabricPercent } = { ...baseLook, ...(article ? articleLooks[article] : undefined) };
  const editLook = (patch: Partial<FabricLook>) => {
    if (article) {
      setArticleLooks(current => ({ ...current, [article]: { ...current[article], ...patch } }));
    } else {
      setBaseLook(current => ({ ...current, ...patch }));
      setArticleLooks(current => {
        const next = { ...current };
        for (const key of Object.keys(next) as Article[]) next[key] = { ...next[key], ...patch };
        return next;
      });
    }
  };
  const setGarmentColor = (garmentColor: string) => editLook({ garmentColor });
  const setTextureScale = (textureScale: number) => editLook({ textureScale });
  const setPrimaryFabric = (primaryFabric: FabricKind) => editLook({ primaryFabric });
  const setSecondaryFabric = (secondaryFabric: FabricKind) => editLook({ secondaryFabric });
  const setSecondaryFabricPercent = (secondaryFabricPercent: number) => editLook({ secondaryFabricPercent });
  const setSurface = (garmentTextureUrl: string, garmentTextureName: string, repeatPrint: boolean) =>
    editLook({ garmentTextureUrl, garmentTextureName, repeatPrint });
  const articleSelector = articles.length > 1 ? (
    <label className="field-label">Clothing article
      <select aria-label="Clothing article" value={article} onChange={event => setSelectedArticle(event.target.value as Article | '')}>
        <option value="">Whole set</option>
        {articles.map(key => <option key={key} value={key}>{ARTICLE_NAMES[key]}</option>)}
      </select>
    </label>
  ) : null;
  const [stitchColor, setStitchColor] = useState('#ffffff');
  const [mannequinColor, setMannequinColor] = useState('#dcd6cb');
  const [fittingPreview,setFittingPreview]=useState<FittingPreview>('none');
  const [garmentScale, setGarmentScale] = useState(1);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [activeArtworkId, setActiveArtworkId] = useState<string | null>(null);
  const [viewSide, setViewSide] = useState<GarmentSide>('front');
  const [backdropColor, setBackdropColor] = useState(()=>STUDIO_BACKGROUNDS[initialStudioTheme()]);
  const [backdropImageUrl, setBackdropImageUrl] = useState('');
  const [backdropImageName, setBackdropImageName] = useState('');
  const [transparentBackground, setTransparentBackground] = useState(false);
  const [autoSpin, setAutoSpin] = useState(false);
  const [lightIntensity, setLightIntensity] = useState(4.4);
  const [saveStatus, setSaveStatus] = useState('Ready');
  const [isRecording, setIsRecording] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingApng, setIsExportingApng] = useState(false);
  const viewportApiRef = useRef<ViewportApi | null>(null);
  const composerRef=useRef<WorkspaceHandle>(null),productionRef=useRef<ProductionHandle>(null);
  const artworkInputRef = useRef<HTMLInputElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const backdropInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const exportBusy = busy || isRecording || isExportingPng || isExportingApng;

  useEffect(()=>{
    let current=true;
    void readLocalStudio<RecoveryCopy>('recovery').then(copy=>{
      if(current&&copy)setRecovery({savedAt:copy.savedAt,name:copy.name});
    }).catch(()=>{});
    void readLocalStudio<Colorway[]>('colorways').then(saved=>{
      if(current&&saved)setColorways(saved);
    }).catch(()=>{});
    return ()=>{current=false;};
  },[]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    if (backdropColor === STUDIO_BACKGROUNDS[theme] && !transparentBackground && !backdropImageUrl) {
      setBackdropColor(STUDIO_BACKGROUNDS[next]);
    }
    setTheme(next);
    try { localStorage.setItem('ghost-model-studio-theme', next); } catch { /* Theme remains available for this tab. */ }
  };

  const runWorkshop = async (task: () => Promise<void|string>, pending = 'Preparing export…', success = 'Export ready') => {
    if (exportBusy) return;
    setBusy(true);
    setSaveStatus(pending);
    try {
      const message=await task();
      setSaveStatus(message||success);
    } catch (error) {
      setSaveStatus(error instanceof Error ? error.message : 'Could not complete the operation.');
    } finally {
      setBusy(false);
    }
  };

  const modelSource = useMemo(() => {
    if (modelKey === 'custom' && customModel) return customModel;
    return BUILT_IN_MODELS[modelKey === 'custom' ? DEFAULT_MODEL_KEY : modelKey];
  }, [modelKey, customModel, construction]);

  const libraryKeys = libraryCategory === 'Favorites' ? favorites
    : libraryCategory === 'Recent' ? recent
    : BROWSE_MODEL_KEYS.filter(key => libraryCategory === 'All' || BUILT_IN_MODELS[key].category === libraryCategory);
  const query = librarySearch.trim().toLowerCase();
  const matchingBlanks = libraryKeys.filter(isBuiltInModelKey).filter(key => {
    if (ARCHIVED_BLANK_KEYS.has(key)) return false;
    const { label, category, searchText } = BUILT_IN_MODELS[key];
    return [label, category, searchText].join(' ').toLowerCase().includes(query);
  });
  const currentLibraryKey = modelKey === 'custom' ? customModel?.libraryId ?? 'custom' : modelKey;
  const matchesSavedView = (id: string) => libraryCategory === 'All' || libraryCategory === 'Saved garments'
    || libraryCategory === 'Favorites' && favorites.includes(id) || libraryCategory === 'Recent' && recent.includes(id);
  const visibleSavedGarments = savedGarments.filter(garment => matchesSavedView(garment.id)
    && `${garment.name} ${garment.detail}`.toLowerCase().includes(query));
  if (libraryCategory === 'Recent') visibleSavedGarments.sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));
  const showImported = customModel && !savedGarments.some(garment => garment.id === customModel.libraryId)
    && matchesSavedView(customModel.libraryId ?? 'custom') && customModel.label.toLowerCase().includes(query);

  const activeArtwork = artworks.find((artwork) => artwork.id === activeArtworkId) ?? null;
  const exportModelName = modelSource.label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

  const updateArtwork = useCallback((id: string, update: Partial<Artwork>) => {
    if(studio.snap){
      if(update.x!==undefined){const nearest=Math.round(update.x/90)*90;if(Math.abs(nearest-update.x)<2)update.x=nearest;}
      if(update.y!==undefined&&Math.abs(update.y)<2)update.y=0;
    }
    setArtworks((current) => current.map((artwork) => artwork.id === id ? { ...artwork, ...update } : artwork));
    setSaveStatus('Unsaved changes');
  }, [studio.snap]);

  const addArtworkFiles = (files: FileList | null) => {
    const selected=Array.from(files??[]);
    if (artworkInputRef.current) artworkInputRef.current.value = '';
    if(!selected.length)return;
    void runWorkshop(async()=>{
      const capacity=8-artworks.length;
      if(capacity<=0)throw Error('Remove a print or embroidery placement to make room.');
      const supported=selected.filter(file=>['image/png','image/jpeg','image/webp'].includes(file.type));
      const results=await Promise.all(supported.slice(0,capacity).map(async(file):Promise<Artwork|null>=>{
        const url=URL.createObjectURL(file);
        const image=new Image();image.src=url;
        try { await image.decode(); }
        catch { URL.revokeObjectURL(url); return null; }
        return {id:crypto.randomUUID(),name:file.name,url,side:viewSide,x:SIDE_ANGLE[viewSide],y:modelSource.category==='Sets'?35:0,scale:.72,
          rotation:0,opacity:1,tint:'#ffffff',colorize:false,aspect:image.naturalWidth/Math.max(image.naturalHeight,1)};
      }));
      const imported=results.filter(art=>art!==null);
      if(!imported.length)throw Error('Could not read a selected PNG, JPG, or WebP print.');
      setArtworks(current=>[...current,...imported].slice(0,8));
      setActiveArtworkId(imported.at(-1)!.id);setAutoSpin(false);
      return `${imported.length} ${imported.length===1?'print':'prints'} added${selected.length>imported.length?` · ${selected.length-imported.length} skipped`:''}`;
    },'Opening artwork…');
  };

  const printArtworks=artworks.filter(art=>!art.embroidery);
  const placedArtwork = printArtworks.find(artwork => artwork.composed || artwork.name === 'Layered artwork');
  const addComposedArtwork = (blob: Blob, aspect: number, frame?: GarmentArtworkFrame) => {
    if (!placedArtwork && artworks.length >= 8) {
      setSaveStatus('Remove one print before placing more artwork');
      return false;
    }
    const url = URL.createObjectURL(blob);
    const artwork: Artwork = placedArtwork
      ? { ...placedArtwork, url, aspect, composed: true,
        scale: !frame && placedArtwork.frameSpan ? .72 / Math.max(1, aspect / 1.9) : placedArtwork.scale }
      : { id: crypto.randomUUID(), name: 'Layered artwork', url, composed: true, side: viewSide,
        x: SIDE_ANGLE[viewSide], y: 0, rotation: 0,
        scale: .72 / Math.max(1, aspect / 1.9), opacity: 1, tint: '#ffffff', colorize: false, aspect };
    artwork.frameSpan = frame?.span;
    if (frame) {
      Object.assign(artwork, { side: frame.side, x: SIDE_ANGLE[frame.side], y: 0, scale: 1, rotation: 0,
        mirror: false, repeat: 1, zone: 'whole' });
      setViewSide(frame.side);
    }
    if (placedArtwork) {
      URL.revokeObjectURL(placedArtwork.url);
      setArtworks(items => items.map(item => item.id === artwork.id ? artwork : item));
    } else setArtworks(items => [...items, artwork]);
    setActiveArtworkId(artwork.id);
    setAutoSpin(false);
    setSaveStatus('Unsaved changes');
    return true;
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

  const handleTextureFile = async (file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    setSurface(await readFileData(file), file.name, false);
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

  const openSavedGarment = (garment: SavedGarment, pending = false) => {
    if (modelKey === 'custom' && customModel?.libraryId === garment.id) return;
    if (customModel?.path) {
      URL.revokeObjectURL(customModel.path);
      incomingGarments.current.delete(customModel.path);
    }
    const path = URL.createObjectURL(garment.file);
    if (pending) incomingGarments.current.set(path, garment);
    setCustomModel({
      id: 'custom', libraryId: garment.id, label: garment.name,
      detail: garment.detail, type: garment.type, path, thumbnail: garment.thumbnail || undefined,
    });
    setStudio(s => ({ ...s, hiddenParts: [], seamColors: {}, seamsVisible: true }));
    setArticleLooks({});
    setSelectedArticle('');
    setFittingPreview('none');
    setActiveArtworkId(null);
    setModelKey('custom');
    const next = [garment.id, ...recent.filter(id => id !== garment.id)].slice(0, 8);
    setRecent(next);
    localStorage.setItem('threadlab-recent', JSON.stringify(next));
    setSaveStatus(pending ? 'Preparing garment for the Library' : `Opened ${garment.name}`);
  };
  const handleModelFile = (file?: File, fromProduction = false) => {
    if (!file) return;
    const type = file.name.split('.').pop()?.toLowerCase();
    if (type !== 'glb' && type !== 'fbx') return;
    openSavedGarment({
      id: `garment:${crypto.randomUUID()}`,
      name: file.name.replace(/\.(glb|fbx)$/i, '').trim() || 'Untitled garment',
      detail: fromProduction ? 'Created in Pattern & seams' : `Local ${type.toUpperCase()} model`,
      type, file, thumbnail: '', createdAt: Date.now(),
    }, true);
    setLibrarySearch('');
    setLibraryCategory('Saved garments');
    setActivePanel('library');
  };

  const openPatternBuilder=()=>{
    setActivePanel('production');
    productionRef.current?.openBuilder();
  };
  const dataUrl = async (url: string) => {
    if (!url || url.startsWith('data:')) return url;
    const response = await fetch(url);
    if (!response.ok) throw new Error('A project asset could not be read. Reopen the file and try saving again.');
    return readFileData(await response.blob());
  };

  const projectBlob = async () => {
    const [artworkEditor, productionEditor, modelData, textureData, backdropData, savedArtwork] = await Promise.all([
      composerRef.current?.snapshot(),
      productionRef.current?.snapshot(),
      dataUrl(modelKey==='custom'?customModel?.path??'':''),
      dataUrl(baseLook.garmentTextureUrl),
      dataUrl(backdropImageUrl),
      Promise.all(artworks.map(async (art) => ({ ...art, url: await dataUrl(art.url) }))),
    ]);
    const project = {
      schema: 'ghost-model-studio-project-3',
      ...baseLook, articleLooks, selectedArticle,
      artworkEditor, productionEditor, modelKey, stitchColor, mannequinColor,
      customModel: modelKey==='custom'&&customModel ? { ...customModel, path: modelData } : null,
      garmentTextureUrl: textureData, garmentScale,
      artworks: savedArtwork,
      studio, backdropColor, backdropImageUrl: backdropData, backdropImageName,
      transparentBackground, lightIntensity, construction, fittingPreview, viewSide,
    };
    return new Blob([JSON.stringify(project)],{type:'application/json'});
  };
  const exportProject=async()=>saveExportBlob(await projectBlob(),`3D-Ghost-Model-Studio-${exportModelName}-Editable-Project.json`);
  const checkpointProject=async()=>{
    const copy={savedAt:Date.now(),name:modelSource.label,project:await projectBlob()};
    await writeLocalStudio('recovery',copy);
    setRecovery({savedAt:copy.savedAt,name:copy.name});
  };
  const checkpointBeforeReplace=async()=>{
    try { await checkpointProject(); return true; }
    catch { return false; }
  };
  const openProject=async(file:Blob)=>{
    if(file.size>300*1024*1024)throw Error('Project must be smaller than 300 MB.');
    const p=JSON.parse(await file.text());
    if(!p||!['threadlab-project-2','threadlab-project-3','ghost-model-studio-project-3'].includes(p.schema)||!validHex(p.garmentColor)||!validHex(p.stitchColor)||!Array.isArray(p.artworks)||p.artworks.length>8||
      !(Object.hasOwn(BUILT_IN_MODELS,p.modelKey)||(p.modelKey==='custom'&&['glb','fbx'].includes(p.customModel?.type)&&typeof p.customModel?.label==='string'&&typeof p.customModel?.path==='string'&&p.customModel.path.startsWith('data:'))))throw Error('Invalid 3D Ghost Model Studio project.');
    const ids=new Set<string>();
    for(const a of p.artworks as Artwork[]){
      if(!a||typeof a.id!=='string'||ids.has(a.id)||typeof a.name!=='string'||typeof a.url!=='string'||!a.url.startsWith('data:image/')||
        !EMBROIDERY_SIDES.includes(a.side)||!validHex(a.tint)||![a.x,a.y,a.scale,a.aspect,a.rotation,a.opacity].every(Number.isFinite)||a.scale<=0||a.aspect<=0||
        (a.frameSpan!==undefined&&!inside(a.frameSpan,.01,20))||(a.zone!==undefined&&!Object.hasOwn(PRINT_ZONES,a.zone))||
        (a.embroidery!==undefined&&!validEmbroideryArtwork(a.embroidery)))throw Error('Invalid artwork in project.');
      ids.add(a.id);
    }
    if(!Object.hasOwn(FABRIC_OPTIONS,p.primaryFabric)||!Object.hasOwn(FABRIC_OPTIONS,p.secondaryFabric)||![p.textureScale,p.secondaryFabricPercent,p.garmentScale,p.lightIntensity].every(Number.isFinite))throw Error('Invalid garment settings.');
    const s={...DEFAULT_STUDIO,...p.studio};if(![s.width,s.length,s.depth,s.fps,s.duration].every(Number.isFinite)||!Array.isArray(s.hiddenParts))throw Error('Invalid workshop settings.');
    if(p.schema!=='threadlab-project-2'){
      await Promise.all([composerRef.current?.validate(p.artworkEditor),productionRef.current?.validate(p.productionEditor)]);
    }
    const madeCopy=await checkpointBeforeReplace();
    if(p.schema!=='threadlab-project-2'){
      await Promise.all([composerRef.current?.load(p.artworkEditor),productionRef.current?.load(p.productionEditor)]);
    }else{composerRef.current?.reset();productionRef.current?.reset();}
    artworks.forEach(art=>URL.revokeObjectURL(art.url));
    if(customModel?.path)URL.revokeObjectURL(customModel.path);
    URL.revokeObjectURL(garmentTextureUrl);URL.revokeObjectURL(backdropImageUrl);
    setConstruction({...DEFAULT_CONSTRUCTION,...p.construction});
    const restoredFit=p.modelKey==='custom'&&isHoodieSelection(p.customModel?.hoodie)?p.customModel.hoodie:undefined;
    setCustomModel(p.modelKey==='custom'?{...p.customModel,hoodie:restoredFit}:null);setModelKey(p.modelKey);setStitchColor(p.stitchColor);setMannequinColor(validHex(p.mannequinColor)?p.mannequinColor:'#171717');
    const textureUrl = typeof p.garmentTextureUrl === 'string' && p.garmentTextureUrl.startsWith('data:image/') ? p.garmentTextureUrl : '';
    const textureName = String(p.garmentTextureName || '');
    setBaseLook({
      garmentColor: p.garmentColor,
      garmentTextureUrl: textureUrl, garmentTextureName: textureName,
      repeatPrint: !!textureUrl && isRepeatPrint(p.repeatPrint, textureUrl, textureName),
      textureScale: clamp(p.textureScale,1,10),
      primaryFabric: p.primaryFabric, secondaryFabric: p.secondaryFabric,
      secondaryFabricPercent: clamp(p.secondaryFabricPercent,0,100),
    });
    setArticleLooks(readArticleLooks(p.articleLooks));
    setSelectedArticle(Object.hasOwn(ARTICLE_NAMES, p.selectedArticle) ? p.selectedArticle : '');
    setGarmentScale(clamp(p.garmentScale,.6,1.5));
    setArtworks(p.artworks);setActiveArtworkId(null);setBackdropColor(validHex(p.backdropColor)?p.backdropColor:'#ebe8e1');setTransparentBackground(Boolean(p.transparentBackground));setLightIntensity(clamp(p.lightIntensity,1,8));
    const backdrop = typeof p.backdropImageUrl === 'string' && p.backdropImageUrl.startsWith('data:image/');
    setBackdropImageUrl(backdrop ? p.backdropImageUrl : '');
    setBackdropImageName(backdrop ? String(p.backdropImageName ?? '') : '');
    setFittingPreview(p.fittingPreview === 'male' || p.fittingPreview === 'female' ? p.fittingPreview : 'none');
    setViewSide(['front', 'back', 'left', 'right'].includes(p.viewSide) ? p.viewSide : 'front');
    setAutoSpin(false);
    setStudio({...s,width:clamp(s.width,.8,1.2),length:clamp(s.length,.8,1.2),depth:clamp(s.depth,.8,1.2),fps:[24,30,60].includes(s.fps)?s.fps:30,duration:[3,6,10].includes(s.duration)?s.duration:6,rotationResolution:ROTATION_RESOLUTIONS.some(option=>option.value===s.rotationResolution)?s.rotationResolution:DEFAULT_STUDIO.rotationResolution});
    return madeCopy;
  };
  const importProject=async(file?:File)=>{
    if(file)await runWorkshop(async()=>await openProject(file)?'Project opened · previous copy kept':'Project opened · local recovery unavailable','Opening project…');
  };
  const restoreRecovery=()=>runWorkshop(async()=>{
    const copy=await readLocalStudio<RecoveryCopy>('recovery');
    if(!copy)throw Error('There is no local recovery copy.');
    return await openProject(copy.project)?'Recovery restored · previous copy kept':'Recovery restored';
  },'Restoring recovery copy…');
  const chooseModel=(key:BuiltInModelKey)=>{if (key !== modelKey) { setSelectedArticle(''); setArticleLooks({}); } setModelKey(key);setStudio(s=>({...s,hiddenParts:[],seamColors:{}}));const next=[key,...recent.filter(k=>k!==key)].slice(0,8);setRecent(next);localStorage.setItem('threadlab-recent',JSON.stringify(next));};
  const persistColorways=async(next:Colorway[])=>{
    await writeLocalStudio('colorways',next);
    setColorways(next);
  };
  const saveColorway=async()=>{
    if(!viewportApiRef.current)throw Error('Wait for the garment to load.');
    const name=colorwayName.trim();
    if(!name)throw Error('Enter a colorway name.');
    const [preview,texture]=await Promise.all([viewportApiRef.current.snapshot(),dataUrl(garmentTextureUrl)]);
    const canvas=document.createElement('canvas');canvas.width=240;canvas.height=220;
    const image=new Image();image.src=preview;await image.decode();
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Could not make a colorway thumbnail.');
    const scale=Math.min(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight);
    const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
    ctx.fillStyle=backdropColor;ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,(canvas.width-width)/2,(canvas.height-height)/2,width,height);
    const {weaveAngle,surfaceStrength,roughness,ribColor,ribIndependent,seamColors}=studio;
    const storedColorways=await readLocalStudio<Colorway[]>('colorways')??colorways;
    const previous=storedColorways.find(item=>item.name===name);
    const next:Colorway={id:previous?.id??crypto.randomUUID(),name,color:garmentColor,stitch:stitchColor,
      studio:{weaveAngle,surfaceStrength,roughness,ribColor,ribIndependent,seamColors},preview:canvas.toDataURL('image/jpeg',.8),
      fabric:{primary:primaryFabric,secondary:secondaryFabric,mix:secondaryFabricPercent,scale:textureScale,url:texture,name:garmentTextureName,repeatPrint}};
    await persistColorways(previous?storedColorways.map(item=>item.id===next.id?next:item):[...storedColorways,next]);
  };
  const applyColorway=(colorway:Colorway)=>{
    const {weaveAngle,surfaceStrength,roughness,ribColor,ribIndependent,seamColors}=colorway.studio;
    setGarmentColor(colorway.color);setStitchColor(colorway.stitch);
    setStudio(settings=>({...settings,weaveAngle,surfaceStrength,roughness,ribColor,ribIndependent,seamColors}));
    const fabric=colorway.fabric;
    if(fabric){
      setPrimaryFabric(fabric.primary);setSecondaryFabric(fabric.secondary);setSecondaryFabricPercent(fabric.mix);setTextureScale(fabric.scale);
      setSurface(fabric.url, fabric.name, !!fabric.url && isRepeatPrint(fabric.repeatPrint, fabric.url, fabric.name));
    }
    setColorwayName(colorway.name);setSaveStatus(`Applied ${colorway.name}`);
  };

  const resetStudio = () => {
    composerRef.current?.reset();productionRef.current?.reset();setConstruction(DEFAULT_CONSTRUCTION);
    setStudio(DEFAULT_STUDIO);
    artworks.forEach((artwork) => URL.revokeObjectURL(artwork.url));
    if (garmentTextureUrl) URL.revokeObjectURL(garmentTextureUrl);
    if (backdropImageUrl) URL.revokeObjectURL(backdropImageUrl);
    if (customModel?.path) URL.revokeObjectURL(customModel.path);
    setCustomModel(null);
    setModelKey(DEFAULT_MODEL_KEY);
    setArticleLooks({});
    setSelectedArticle('');
    setBaseLook({ garmentColor: '#171717', garmentTextureUrl: '', garmentTextureName: '', repeatPrint: false,
      textureScale: 3, primaryFabric: 'fleece', secondaryFabric: 'polyester', secondaryFabricPercent: 0 });
    setStitchColor('#ffffff');
    setMannequinColor('#dcd6cb');
    setFittingPreview('none');
    setGarmentScale(1);
    setArtworks([]);
    setActiveArtworkId(null);
    setViewSide('front');
    setBackdropColor(STUDIO_BACKGROUNDS[theme]);
    setBackdropImageUrl('');
    setBackdropImageName('');
    setTransparentBackground(false);
    setAutoSpin(false);
    setLightIntensity(4.4);
    viewportApiRef.current?.resetCamera();
  };

  const startFreshProject=()=>runWorkshop(async()=>{
    const madeCopy=await checkpointBeforeReplace();
    resetStudio();
    setActivePanel('library');
    return madeCopy?'New project · previous copy kept':'New project · local recovery unavailable';
  },'Starting a new project…');

  const exportRotation = async () => {
    if (exportBusy || !viewportApiRef.current) return;
    setIsRecording(true);
    setAutoSpin(false);
    setSaveStatus('Recording 360° video');
    try {
      await viewportApiRef.current.recordRotation(`3D-Ghost-Model-Studio-${exportModelName}-360-Rotation`);
      setSaveStatus('360° video exported');
    } catch (reason) {
      console.error(reason);
      setSaveStatus(reason instanceof Error ? reason.message : 'Video export failed');
    } finally {
      setIsRecording(false);
    }
  };

  const exportPng = async () => {
    if (exportBusy || !viewportApiRef.current) return;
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
    if (exportBusy || !viewportApiRef.current) return;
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

  const projectActions=<>
    <button type="button" disabled={exportBusy} className="button button-ghost" onClick={() => void runWorkshop(exportProject,'Preparing project…','Project file ready')}>Save project</button>
    <button type="button" disabled={exportBusy} className="button button-ghost" onClick={()=>projectInputRef.current?.click()}>Open project</button>
    <button type="button" disabled={exportBusy} className="button button-ghost" onClick={()=>void runWorkshop(checkpointProject,'Saving recovery copy…','Local recovery saved')}>Save recovery copy</button>
    <button type="button" disabled={exportBusy||!recovery} className="button button-ghost" onClick={()=>void restoreRecovery()}
      title={recovery?`${recovery.name} · ${new Date(recovery.savedAt).toLocaleString()}`:'Save a recovery copy to restore it here'}>Restore local recovery</button>
    <button type="button" disabled={exportBusy} className="button button-ghost" onClick={()=>void startFreshProject()}>Start over</button>
  </>;
  const exportActions=<>
    <button className="button button-video" type="button" onClick={()=>void exportRotation()} disabled={exportBusy}>{isRecording?'Recording 360°…':'Export 360° Video'}</button>
    <button className="button button-video" type="button" onClick={()=>void exportAnimatedPng()} disabled={exportBusy}>{isExportingApng?'Rendering APNG…':'Export 360° APNG'}</button>
    <button className="button button-dark" type="button" onClick={()=>void exportPng()} disabled={exportBusy}>{isExportingPng?'Rendering PNG…':'Export PNG'}</button>
  </>;
  const setCameraView=(side:GarmentSide)=>{
    viewportApiRef.current?.resetCamera(true);
    setActiveArtworkId(null);setViewSide(side);setAutoSpin(false);
  };
  const fabricControls = (
    <section className="control-section" aria-label="Fabric controls">
      {articleSelector}
      <label className="field-label">Garment color <output>{garmentColor.toUpperCase()}</output></label>
      {repeatPrint && <p className="microcopy">The repeat pattern supplies the visible colors. Edit them in Production or remove the pattern to show the garment color.</p>}
      <div className="swatches">
        {GARMENT_SWATCHES.map((swatch) => (
          <button type="button" key={swatch} className={`swatch ${garmentColor === swatch ? 'is-active' : ''}`} style={{ '--swatch': swatch } as React.CSSProperties} onClick={() => { setGarmentColor(swatch); setSaveStatus('Unsaved changes'); }} aria-label={`Set garment color to ${swatch}`} />
        ))}
        <label className="custom-color" title="Choose a custom garment color">
          <input aria-label="Custom garment color" type="color" value={garmentColor} onChange={(event) => { setGarmentColor(event.target.value); setSaveStatus('Unsaved changes'); }} />
          <span>+</span>
        </label>
      </div>
      {(modelSource.stitchMaterialNames?.length || parts.some(p=>p.kind==='stitch')) && (
        <div className="special-material-card">
          <label className="field-label">Contrast stitching</label>
          <div className="special-material-row">
            <input aria-label="Stitch color" type="color" value={stitchColor} onChange={(event) => { setStitchColor(event.target.value); setSaveStatus('Unsaved changes'); }} />
            <output>{stitchColor.toUpperCase()}</output>
          </div>
          </div>
        )}
        {(modelSource.fittedBase || modelSource.mannequinMeshKeywords?.length || parts.some(p=>p.kind==='mannequin')) && (
          <div className="special-material-card">
            <label className="field-label" htmlFor="mannequin-color">Mannequin color</label>
            <div className="special-material-row">
              <input id="mannequin-color" type="color" value={mannequinColor} onChange={(event) => { setMannequinColor(event.target.value); setSaveStatus('Unsaved changes'); }} />
              <output>{mannequinColor.toUpperCase()}</output>
            </div>
          <div className="mannequin-choice">
            <button type="button" className={mannequinColor === '#171717' ? 'is-active' : ''} onClick={() => { setMannequinColor('#171717'); setSaveStatus('Unsaved changes'); }}>Black</button>
            <button type="button" className={mannequinColor === '#ffffff' ? 'is-active' : ''} onClick={() => { setMannequinColor('#ffffff'); setSaveStatus('Unsaved changes'); }}>White</button>
            </div>
            <p className="microcopy">Independent from garment and stitching colors.</p>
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
        <button className="text-action danger" type="button" onClick={() => { setSurface('', '', false); }}>Remove custom texture</button>
      )}
    </section>
  );
  return (
    <main className="studio-shell studio-redesign layout-workbench" data-theme={theme}>
      <input ref={artworkInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => addArtworkFiles(event.target.files)} />
      <input ref={textureInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => handleTextureFile(event.target.files?.[0])} />
      <input ref={modelInputRef} hidden type="file" accept=".glb,.fbx" onChange={(event) => {
        handleModelFile(event.target.files?.[0]);
        event.target.value = '';
      }} />
      <input ref={backdropInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => handleBackdropFile(event.target.files?.[0])} />
      <input ref={projectInputRef} hidden type="file" accept=".json,application/json" onChange={(event) => {
        void importProject(event.target.files?.[0]);
        event.target.value = '';
      }} />

      <StudioHeader theme={theme} onToggleTheme={toggleTheme}
        fileActions={projectActions} exportActions={exportActions} status={saveStatus} onHelp={()=>setShowGuide(true)} />

      <WorkbenchTools panel={activePanel} onPanel={setActivePanel}/>
      <div className="studio-grid" data-workspace={activePanel}>
        <aside className="control-panel model-panel" hidden={activePanel!=='library'}>
          <StudioInspectorHeading panel="library" />
          <section className="control-section">
            <label className="field-label">Search garments<input type="search" placeholder="Hoodie, jacket, shorts…" value={librarySearch} onChange={e=>setLibrarySearch(e.target.value)}/></label>
            <label className="field-label">Category
              <select aria-label="Category" value={libraryCategory} onChange={e => setLibraryCategory(e.target.value as LibraryCategory)}>
                {LIBRARY_CATEGORIES.map(category => <option key={category}>{category}</option>)}
              </select>
            </label>
            <div className="model-options">
              {matchingBlanks.map(key => {
                const blank = BUILT_IN_MODELS[key];
                return (
                  <button type="button" key={key} className={`model-option ${modelKey === key ? 'is-active' : ''}`} onClick={() => chooseModel(key)} aria-pressed={modelKey === key}>
                    <span className="garment-glyph">{blank.thumbnail ? <img src={blank.thumbnail} alt="" loading="lazy" decoding="async" /> : '3D'}</span>
                    <span><strong>{blank.label}</strong><small>{blank.detail}</small></span>
                    <span className="radio-dot" />
                  </button>
                );
              })}
              {visibleSavedGarments.map(garment => (
                <button type="button" key={garment.id} className={`model-option ${currentLibraryKey === garment.id ? 'is-active' : ''}`}
                  onClick={() => openSavedGarment(garment)} aria-pressed={currentLibraryKey === garment.id}>
                  <span className="garment-glyph"><img src={garment.thumbnail} alt="" loading="lazy" decoding="async" /></span>
                  <span><strong>{garment.name}</strong><small>{garment.detail}</small></span>
                  <span className="radio-dot" />
                </button>
              ))}
              {showImported && (
                <button type="button" className={`model-option ${modelKey === 'custom' ? 'is-active' : ''}`} onClick={() => setModelKey('custom')} aria-pressed={modelKey === 'custom'}>
                  <span className="garment-glyph">{customModel.thumbnail && <img src={customModel.thumbnail} alt="" decoding="async" />}</span>
                  <span><strong>{customModel.label}</strong><small>{customModel.detail}</small></span>
                  <span className="radio-dot" />
                </button>
              )}
              {!matchingBlanks.length && !visibleSavedGarments.length && !showImported && <p className="microcopy">No garments found.</p>}
            </div>
            <button className="text-action" type="button" onClick={() => modelInputRef.current?.click()}>＋ Import another GLB or FBX model</button>
            <button className="text-action" onClick={()=>{const next=favorites.includes(currentLibraryKey)?favorites.filter(k=>k!==currentLibraryKey):[...favorites,currentLibraryKey];setFavorites(next);localStorage.setItem('threadlab-favorites',JSON.stringify(next));}}>{favorites.includes(currentLibraryKey)?'★ Remove favorite':'☆ Favorite this garment'}</button>
            <p className="microcopy">{modelSource.fittedBase ? 'Sewn in the custom garment builder.' : modelSource.id === 'custom' ? 'Imported from a local file.' : modelSource.id==='aiprintgenStreetwear'?'Source: your AIPRINTGEN preview. Correct figure retained; cotton, ribbing, mannequin and double stitching separated.':'Source: premade model supplied to this project.'}</p>
            <button className="text-action" type="button" onClick={openPatternBuilder}>Open Pattern &amp; seams</button>
          </section>
        </aside>

        <aside className="control-panel customization-panel" ref={inspectorRef} data-panel={activePanel} hidden={activePanel==='library'}>
          <StudioInspectorHeading panel={activePanel} />
          <div data-editor-panel="workshop"><StudioTools fabricControls={fabricControls} value={studio} change={setStudio} parts={parts} busy={exportBusy} exportModel={()=>void runWorkshop(async()=>{if(!viewportApiRef.current)throw Error('Wait for model');await viewportApiRef.current.exportModel(`3D-Ghost-Model-Studio-${exportModelName}-Customized.glb`);})} exportViews={()=>void runWorkshop(async()=>{if(!viewportApiRef.current)throw Error('Wait for model');await viewportApiRef.current.exportViews(`3D-Ghost-Model-Studio-${exportModelName}-Front-Back-4K.png`);})} exportFrames={()=>void runWorkshop(async()=>{if(!viewportApiRef.current)throw Error('Wait for model');await viewportApiRef.current.exportFrames(`3D-Ghost-Model-Studio-${exportModelName}-360-4K-Frames.zip`);})}/></div>
          <section className="production-studio" data-editor-panel="colorways"><h2>Colorways</h2>
            <p className="microcopy">Save the current fabric, texture, ribbing, and thread together. Choose a saved colorway to apply it to the current garment.</p>
            <label>Colorway name<input maxLength={60} value={colorwayName} onChange={e=>setColorwayName(e.target.value)}/></label>
            <button disabled={exportBusy||!colorwayName.trim()} onClick={()=>void runWorkshop(saveColorway,'Saving colorway…','Colorway saved')}>
              {colorways.some(item=>item.name===colorwayName.trim())?'Update saved colorway':'Save current colorway'}</button>
            <div className="colorway-grid">{colorways.map(c=><article key={c.id}>
              <button disabled={exportBusy} onClick={()=>applyColorway(c)} aria-label={`Apply ${c.name}`}><img src={c.preview} alt=""/><span>{c.name}</span></button>
              <button disabled={exportBusy} aria-label={`Remove ${c.name}`} onClick={()=>void runWorkshop(async()=>{
                const saved=await readLocalStudio<Colorway[]>('colorways')??colorways;
                await persistColorways(saved.filter(item=>item.id!==c.id));
              },'Removing colorway…','Colorway removed')}>Remove</button>
            </article>)}</div>
          </section>
          <div data-editor-panel="production"><ProductionStudio ref={productionRef} onDirty={()=>setSaveStatus('Unsaved changes')} active={activePanel === 'production'} onPatternOpenChange={setPatternEditorOpen} articleSelector={articleSelector} onGarment={file => handleModelFile(file, true)} garment={modelSource.label} composition={`${100-secondaryFabricPercent}% ${primaryFabric} / ${secondaryFabricPercent}% ${secondaryFabric}`} color={garmentColor} stitch={stitchColor} construction={construction} setConstruction={setConstruction} configurable={false} save={saveExportBlob} snapshot={async()=>{if(!viewportApiRef.current)throw Error('Wait for the garment to load');return viewportApiRef.current.snapshot();}} garmentViews={async()=>{if(!viewportApiRef.current)throw Error('Wait for the garment to load');return viewportApiRef.current.garmentViews();}} decorationSpecs={()=>viewportApiRef.current?.decorationSpecs()??[]} onPattern={(url, name, solidColor) => {
            editLook({
              garmentTextureUrl: url, garmentTextureName: url ? name : '', repeatPrint: !!url,
              ...(solidColor ? { garmentColor: solidColor } : {}),
            });
            setSaveStatus('Unsaved changes');
          }}/></div>
          <section className="control-section" data-editor-panel="artwork">
            <div className="artwork-preview-dock" ref={setArtworkPreviewHost} aria-label="Layered artwork preview" role="region" />
            <div className="section-title"><span>03</span><h2>DTF artwork</h2><span className="section-count">{printArtworks.length} {printArtworks.length===1?'print':'prints'}</span></div>
            {!activeArtwork && <p className="microcopy">Add or select a print to adjust its placement.</p>}
            {activeArtwork && !activeArtwork.embroidery && (
              <div className="placement-card">
                <div className="layer-actions">
                  <button onClick={()=>updateArtwork(activeArtwork.id,{hidden:!activeArtwork.hidden})}>{activeArtwork.hidden?'Show':'Hide'} layer</button>
                  <button onClick={()=>updateArtwork(activeArtwork.id,{locked:!activeArtwork.locked})}>{activeArtwork.locked?'Unlock':'Lock'} layer</button>
                  <button disabled={exportBusy||artworks.length>=8} onClick={()=>void runWorkshop(async()=>{
                    const id=crypto.randomUUID();
                    const url=await dataUrl(activeArtwork.url);
                    setArtworks(a=>[...a,{...activeArtwork,id,url,composed:undefined,name:activeArtwork.name+' copy'}]);
                    setActiveArtworkId(id);
                  },'Duplicating print…','Print duplicated')}>Duplicate</button>
                  <button onClick={()=>setArtworks(a=>[...a.filter(x=>x.id!==activeArtwork.id),activeArtwork])}>Bring to front</button>
                  <button onClick={()=>setArtworks(a=>[activeArtwork,...a.filter(x=>x.id!==activeArtwork.id)])}>Send to back</button>
                </div>
                <p className="microcopy">Continuous 360° placement — drag horizontally to slide around the garment.</p>
                <label className="field-label">Placement guide<select value={activeArtwork.zone && getModelPrintZones(modelSource).includes(activeArtwork.zone) ? activeArtwork.zone : 'whole'} onChange={e=>{const zone=e.target.value as Artwork['zone'];updateArtwork(activeArtwork.id,{zone,y:zone==='hood'?72:zone?.includes('Leg')?-48:zone==='torso'||zone?.includes('Sleeve')?30:0});}}>{getModelPrintZones(modelSource).map(zone => <option key={zone} value={zone}>{PRINT_ZONES[zone]}</option>)}</select></label>
                <p className="microcopy">Guides use model proportions. Select Entire garment for unrestricted wrapping.</p>
                <div className="layer-actions"><button onClick={()=>{viewportApiRef.current?.resetCamera(true);updateArtwork(activeArtwork.id,{x:0});}}>Center front</button><button onClick={()=>{viewportApiRef.current?.resetCamera(true);updateArtwork(activeArtwork.id,{x:180});}}>Center back</button><button onClick={()=>updateArtwork(activeArtwork.id,{mirror:!activeArtwork.mirror})}>{activeArtwork.mirror?'Unmirror':'Mirror'}</button></div>
                <label className="field-label">Repeat design<select value={activeArtwork.repeat??1} onChange={e=>updateArtwork(activeArtwork.id,{repeat:Number(e.target.value)})}>{[1,2,3,4,6].map(v=><option key={v} value={v}>{v}×</option>)}</select></label>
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
                <label className="range-row"><span>Around garment</span><output>{Math.round(activeArtwork.x)}°</output><input type="range" min="-180" max="180" value={activeArtwork.x} onChange={(event) => updateArtwork(activeArtwork.id, { x: Number(event.target.value) })} /></label>
                <label className="field-label">Print rotation (degrees)<input type="number" step="1" value={activeArtwork.rotation} onChange={(event) => { const angle = Number(event.target.value); if (Number.isFinite(angle)) updateArtwork(activeArtwork.id, { rotation: angle }); }} /></label>
                <label className="range-row"><span>Vertical</span><output>{Math.round(activeArtwork.y)}</output><input type="range" min="-100" max="100" value={activeArtwork.y} onChange={(event) => updateArtwork(activeArtwork.id, { y: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Scale</span><output>{activeArtwork.scale.toFixed(2)}×</output><input type="range" min="0.03" max="3" step="0.01" value={activeArtwork.scale} onChange={(event) => updateArtwork(activeArtwork.id, { scale: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Rotation</span><output>{Math.round(activeArtwork.rotation)}°</output><input type="range" min="-180" max="180" value={activeArtwork.rotation} onChange={(event) => updateArtwork(activeArtwork.id, { rotation: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Opacity</span><output>{Math.round(activeArtwork.opacity * 100)}%</output><input type="range" min="0.2" max="1" step="0.01" value={activeArtwork.opacity} onChange={(event) => updateArtwork(activeArtwork.id, { opacity: Number(event.target.value) })} /></label>
              </div>
            )}
          </section>

          <section className="control-section no-border" data-editor-panel="scene">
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

        <aside className="control-panel artwork-source-panel" aria-label="Artwork layers" hidden={activePanel !== 'artwork'}>
          <h2>Artwork layers</h2>
            <button type="button" className="upload-placeholder" disabled={exportBusy||artworks.length>=8} onClick={() => artworkInputRef.current?.click()}>
              <span>＋</span><strong>Add one or more prints</strong><small>Transparent PNG recommended · JPG and WebP supported</small>
            </button>
            {artworks.length>=8&&<p className="microcopy">All 8 decoration slots are in use.</p>}
            {printArtworks.length > 0 && (
              <div className="artwork-list">
                {printArtworks.map((artwork) => (
                  <div key={artwork.id} className={`artwork-row ${activeArtworkId === artwork.id ? 'is-active' : ''}`}>
                  <button type="button" className="select-print" aria-pressed={activeArtworkId===artwork.id} onClick={() => { setActiveArtworkId(artwork.id); setViewSide(artwork.side); setAutoSpin(false); }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={artwork.url} alt="" />
                    <span><strong>{artwork.name}</strong><small>{artwork.hidden?'Hidden print':artwork.locked?'Locked print':'Surface print'}</small></span>
                  </button>
                  <button type="button" className="remove-print" aria-label={`Remove ${artwork.name}`} onClick={()=>removeArtwork(artwork.id)}>×</button>
                  </div>
                ))}
              </div>
            )}
            <ArtworkComposer ref={composerRef} previewHost={artworkPreviewHost} onDirty={()=>setSaveStatus('Unsaved changes')} apply={addComposedArtwork} placed={!!placedArtwork} save={saveExportBlob}
              garmentGuide={async()=>{if(!viewportApiRef.current)throw Error('Wait for the garment to load');return viewportApiRef.current.garmentGuide(viewSide);}}/>
        </aside>

        <section className="stage-panel" aria-label="Garment preview">
          <StudioStageHud model={modelSource.label} description={modelSource.detail || '3D garment preview'} view={viewSide} spin={autoSpin}
            ready={true} printCount={printArtworks.filter(art=>!art.hidden).length} onView={setCameraView} onSpin={()=>setAutoSpin(value=>!value)}
            onReset={()=>{setCameraView('front');viewportApiRef.current?.resetCamera();}}/>
          <HoodieViewport
            paused={patternEditorOpen}
            studio={studio}
            onParts={setParts}
            onCustomThumbnail={setCustomThumbnail}
            modelSource={modelSource}
            baseLook={baseLook}
            articleLooks={articleLooks}
            garmentScale={garmentScale}
            stitchColor={stitchColor}
            mannequinColor={mannequinColor}
            artworks={artworks}
            activeArtworkId={activeArtworkId}
            viewSide={viewSide}
            backdropColor={backdropColor}
            backdropImageUrl={backdropImageUrl}
            transparentBackground={transparentBackground}
            autoSpin={autoSpin}
            lightIntensity={lightIntensity}
            fittingPreview={fittingPreview}
            onArtworkChange={updateArtwork}
            apiRef={viewportApiRef}
          />
        </section>
      </div>
      {showGuide&&<StudioQuickGuide onClose={()=>setShowGuide(false)}/>}
    </main>
  );
}
