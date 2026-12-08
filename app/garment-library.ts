// Specifications only: garment geometry must come from premade assets.
export type Construction = { closure: 'none'|'buttons'|'zip'; pockets:'none'|'left'|'right'|'both'; flap:boolean; pleats:boolean; fit:number; length:number; sleeve:number };
export const DEFAULT_CONSTRUCTION: Construction = { closure:'buttons', pockets:'both', flap:true, pleats:false, fit:1, length:1, sleeve:1 };

export const LIBRARY_CATEGORIES = ["All", "Hoodies", "Tops", "Bottoms", "Dresses", "Outerwear", "Sets", "Saved garments", "Favorites", "Recent"] as const;
export type LibraryCategory = typeof LIBRARY_CATEGORIES[number];
export type GarmentCategory = Exclude<LibraryCategory, "All" | "Saved garments" | "Favorites" | "Recent">;

export const LIBRARY_BLANKS = [
  ["streetwear-set", "Hoodie & Wide-Leg Pants", "Sets", "Black-Hoodie-and-Wide-Leg-Pants-Single-Mannequin.glb"],
  ["seamed-hoodie", "Two-Piece Hood Pullover", "Hoodies", "HOOD+UP+.blend"],
  ["draped-hoodie", "Draped Pullover", "Hoodies", "drape_hoodie_optimized.glb"],
  ["black-pullover", "Classic Pullover", "Hoodies", "hoodie_black.glb"],
  ["relaxed-hoodie", "Relaxed Hoodie", "Hoodies", "hoodie.glb"],
  ["pocket-hoodie", "Pocket Hoodie", "Hoodies", "hoodie (1).glb"],
  ["hood-down", "Hood-Down Pullover", "Hoodies", "HOOD+DOWN+.blend"],
  ["hi-hoodie", "Hi Hoodie", "Hoodies", "Hi_Hoodie.fbx"],
  ["zip-hoodie", "Zip Hoodie", "Hoodies", "nested/zip hoodie.fbx"],
  ["studio-shirt", "Standard T-Shirt", "Tops", "standard_t-shirt.glb"],
  ["low-poly-tee", "Relaxed T-Shirt", "Tops", "t-shirt___lp.glb"],
  ["raglan-tee", "Raglan T-Shirt", "Tops", "Basic+Raglan+T-shirt+short+sleeve+FormX+BT-25-27.blend"],
  ["crewneck", "Crewneck Sweatshirt", "Tops", "sweatshirt.blend"],
  ["tailored-shorts", "Tailored Shorts", "Bottoms", "man_shorts.glb"],
  ["casual-shorts", "Casual Shorts", "Bottoms", "shorts.glb"],
  ["drawstring-skirt", "Drawstring Skirt", "Bottoms", "black_drawstring_skirt.glb"],
  ["starry-pants", "Starry Pants", "Bottoms", "starry_pants_3d_model.glb"],
  ["sweater-dress", "Sweater Dress", "Dresses", "sweater_dress.glb"],
  ["satin-slip", "Satin Slip Dress", "Dresses", "black_satin_spaghetti_strap_dress.glb"],
  ["chain-dress", "Chain-Trim Dress", "Dresses", "black_sleeveless_cotton_dress_with_chain.glb"],
  ["corset-dress", "Corset Waist Dress", "Dresses", "black_satin_strapless_corset_waist_dress.glb"],
  ["jacket-coat", "Zip Jacket Coat", "Outerwear", "black_jacket_coat.glb"],
  ["varsity-jacket", "Varsity Jacket", "Outerwear", "varsity_jacket.glb"],
  ["jacket-set", "Jacket, Shirt & Pants", "Sets", "jacket_pants_and_shirt.glb"],
  ["crop-top-set", "Crop Top & Pants", "Sets", "basic_crop_top_and_pants.glb"],
  ["utility-set", "Utility Outfit", "Sets", "black_simple_outfit.glb"],
  ["sports-set", "Short-Sleeve Sports Set", "Sets", "khaki_short-sleeved_shorts_sports_suit.glb"],
  ["zip-and-pants", "Zip Top & Pants Base", "Sets", "nested/Basic.fbx"],
  ["dg100024", "Digital Fashion DG100024", "Hoodies", "nested/DG100024.blend"],
  ["dg100118", "Digital Fashion DG100118 Shorts", "Bottoms", "nested/DG100118.gltf"],
] as const satisfies readonly (readonly [string, string, GarmentCategory, string])[];

export type LibraryBlankKey = typeof LIBRARY_BLANKS[number][0];
