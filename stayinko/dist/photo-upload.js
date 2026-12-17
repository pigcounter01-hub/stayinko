// 공개 사진 업로드 최적화.
//
// 방·커뮤니티·프로필 사진은 업로드 전에 브라우저에서 긴 변 기준으로 줄이고
// 다시 인코딩한다. 다시 인코딩하면 EXIF 위치 메타데이터가 제거되고,
// 회전 정보는 픽셀에 반영된다. 증빙 파일(임대계약서·사업자등록 등)은
// 원본 품질을 유지해야 하므로 이 모듈을 거치지 않는다.
//
// 최적화에 실패하면 원본을 그대로 올리지 않고 오류를 던져 사용자에게 알린다.

const staticPhotos = new Set(['image/jpeg','image/png','image/webp']);

export function isStaticPhoto(file) {
  return staticPhotos.has(file?.type);
}

export function fitPhoto(width,height,maxSide) {
  const scale = Math.min(1,maxSide / Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

async function openPhoto(file) {
  if (typeof createImageBitmap === 'function') {
    let bitmap;
    try {
      // EXIF 회전을 픽셀에 반영한다. 옵션을 모르는 브라우저는 예외를
      // 던질 수 있어 옵션 없이 한 번 더 시도한다.
      bitmap = await createImageBitmap(file,{imageOrientation:'from-image'});
    } catch {
      bitmap = await createImageBitmap(file);
    }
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

export async function preparePhotoUpload(file,{maxSide=1600,maxBytes=2*1024*1024}={}) {
  if (!isStaticPhoto(file)) {
    throw new Error('Could not prepare this photo. Try a smaller JPG, PNG or WebP file.');
  }
  let source;
  try {
    source = await openPhoto(file);
    if (!source.width || !source.height) throw new Error('Empty photo');
    const canvas = document.createElement('canvas');
    const maxDimension = Math.min(Math.max(source.width,source.height),maxSide);
    const requestedType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    // 크기를 먼저 줄이기 전에 품질을 낮춰, 해상도를 최대한 유지한다.
    for (const ratio of [1,0.8,0.64,0.5,0.38]) {
      const {width,height} = fitPhoto(source.width,source.height,Math.max(1,Math.floor(maxDimension*ratio)));
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image processing unavailable');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      if (requestedType === 'image/jpeg') {
        // 투명 영역이 검게 변하지 않게 흰 배경을 깐다.
        context.fillStyle = '#fff';
        context.fillRect(0,0,width,height);
      }
      context.drawImage(source.image,0,0,width,height);
      for (const quality of [0.82,0.72,0.62]) {
        const encoded = await new Promise(resolve=>canvas.toBlob(resolve,requestedType,quality));
        if (encoded?.size && encoded.size <= maxBytes && staticPhotos.has(encoded.type)) return encoded;
      }
    }
    throw new Error('Photo exceeds the upload limit');
  } catch {
    throw new Error('Could not prepare this photo. Try a smaller JPG, PNG or WebP file.');
  } finally {
    source?.close();
  }
}
