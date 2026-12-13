const staticPhotos = new Set(['image/jpeg','image/png','image/webp']);

export function fitPhoto(width,height,maxSide) {
  const scale = Math.min(1,maxSide / Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

async function openPhoto(file) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {image:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close()};
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return {image,width:image.naturalWidth,height:image.naturalHeight,close:()=>URL.revokeObjectURL(url)};
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function preparePhotoUpload(file,{maxSide=1800,maxBytes=4*1024*1024}={}) {
  if (!staticPhotos.has(file.type)) return file;
  let source;
  try {
    source = await openPhoto(file);
    if (!source.width || !source.height) throw new Error('Empty photo');
    const canvas = document.createElement('canvas');
    const maxDimension = Math.min(Math.max(source.width,source.height),maxSide);
    for (const ratio of [1,0.75,0.55,0.4]) {
      const {width,height} = fitPhoto(source.width,source.height,Math.max(1,Math.floor(maxDimension*ratio)));
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image processing unavailable');
      context.drawImage(source.image,0,0,width,height);
      const requestedType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
      const encoded = await new Promise(resolve=>canvas.toBlob(resolve,requestedType,0.82));
      if (encoded?.size && encoded.size <= maxBytes && staticPhotos.has(encoded.type)) return encoded;
    }
    throw new Error('Photo exceeds the upload limit');
  } catch {
    throw new Error('Could not prepare this photo. Try a smaller JPG, PNG or WebP file.');
  } finally {
    source?.close();
  }
}
