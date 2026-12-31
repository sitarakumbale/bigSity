// Shrinks a photo in the browser before upload: a 4 MB phone photo becomes ~300 KB.
// Re-drawing it also drops the photo's hidden details (like the GPS location it was taken at).

async function decode(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function draw(src, max, quality) {
  const w = src.width, h = src.height;
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read that photo."))), "image/jpeg", quality));
}

// Returns { full, thumb } JPEG blobs.
export async function preparePhoto(file) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("That isn't a photo.");
  let src;
  try { src = await decode(file); } catch { throw new Error("Couldn't open that photo. Try a JPEG or PNG."); }
  const [full, thumb] = await Promise.all([draw(src, 1600, 0.82), draw(src, 480, 0.75)]);
  src.close?.();
  return { full, thumb };
}
