export function stillExportSize(previewWidth, previewHeight) {
  return previewHeight > previewWidth
    ? { width: 2160, height: 3840 }
    : { width: 3840, height: 2160 };
}

export function animationExportSize(previewWidth, previewHeight) {
  const scale = 640 / Math.max(previewWidth, previewHeight, 1);
  return {
    width: Math.max(1, Math.round(previewWidth * scale)),
    height: Math.max(1, Math.round(previewHeight * scale)),
  };
}
