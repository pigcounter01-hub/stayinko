export function mountRoomPhotoEditor(form, existing, translate) {
  const picker = form.querySelector('[data-room-photo-picker]');
  if (!picker || form.roomPhotoPlan) return;
  const list = form.querySelector('[data-room-photo-list]');
  const notice = list.nextElementSibling;
  const previous = existing?.storedMedia || existing?.media || [];
  const urls = new Map((existing?.media || []).map(file=>[file.path,file.src]));
  const plan = previous.map((file,index)=>({index,label:file?.name || translate('Photo'),type:file?.type,src:urls.get(file?.path)}));
  form.roomPhotoPlan = plan;
  form.closest('dialog')?.addEventListener('close',()=>{
    for (const photo of plan) if (photo.file) URL.revokeObjectURL(photo.src);
  },{once:true});

  function render(focusIndex = null) {
    list.replaceChildren();
    plan.forEach((photo,index)=>{
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = (index===0 ? translate('Cover')+' · ' : '')+photo.label;
      const controls = document.createElement('div');
      controls.className = 'buttons';
      function action(label,disabled,change) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button outline small';
        button.textContent = translate(label);
        button.disabled = disabled;
        button.addEventListener('click',change);
        controls.append(button);
      }
      function move(target) {
        plan.splice(index,1);
        plan.splice(target,0,photo);
        render(target);
      }
      action('Move up',index===0,()=>move(index-1));
      action('Move down',index===plan.length-1,()=>move(index+1));
      action('Make cover',index===0,()=>move(0));
      action('Remove attachment',false,()=>{
        plan.splice(index,1);
        if (photo.file) URL.revokeObjectURL(photo.src);
        notice.textContent = plan.length+'/10';
        render(Math.min(index,plan.length-1));
      });
      if (photo.src) {
        const isVideo = photo.type?.startsWith('video/') || photo.file?.type?.startsWith('video/');
        const thumb = document.createElement(isVideo ? 'video' : 'img');
        thumb.src = photo.src;
        if (isVideo) { thumb.muted = true; thumb.playsInline = true; thumb.preload = 'metadata'; }
        else thumb.alt = '';
        thumb.width = 64;
        thumb.height = 48;
        row.append(thumb);
      }
      row.append(name,controls);
      list.append(row);
    });
    if (focusIndex!==null) {
      const focus = list.children[focusIndex]?.querySelector('button:not([disabled])') || picker;
      focus.focus();
    }
  }

  picker.addEventListener('change',()=>{
    const files = [...picker.files];
    picker.value = '';
    if (plan.length+files.length>10) {
      notice.textContent = translate('Add up to 10 photos or short videos per room post.');
      return;
    }
    if (files.some(file=>!['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'].includes(file.type)
        || !file.size || file.size>(file.type.startsWith('video/') ? 25 : 20)*1024*1024)) {
      notice.textContent = translate('Choose JPG, PNG, or WebP photos up to 20 MB, or MP4, WebM, or MOV short videos up to 25 MB each.');
      return;
    }
    plan.push(...files.map(file=>({file,label:file.name,type:file.type,src:URL.createObjectURL(file)})));
    notice.textContent = plan.length+'/10';
    render();
  });
  render();
}
