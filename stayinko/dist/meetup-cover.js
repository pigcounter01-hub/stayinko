import {preparePhotoUpload} from './photo-upload.js';
const types = ['image/jpeg','image/png','image/webp'];
const limit = 4 * 1024 * 1024;

export async function loadMeetupCovers(client,meetups) {
  const paths = [...new Set(meetups.map(item=>item.cover_path).filter(Boolean))];
  if (!paths.length) return new Map();
  try {
    const {data,error} = await client.storage.from('meetup-covers').createSignedUrls(paths,300);
    if (!error) return new Map(data.filter(item=>item.signedUrl).map(item=>[item.path,item.signedUrl]));
  } catch {
    // The meetup catalog is still usable without photos.
  }
  return new Map();
}

export function mountMeetupCover(card,client,meeting,status,reload) {
  const form = document.createElement('form');
  form.className = 'form';
  form.innerHTML = '<label>Public cover photo<input type="file" accept="image/jpeg,image/png,image/webp" required></label><small>JPG, PNG or WebP up to 4 MB. Anyone can see this photo.</small><div class="buttons"><button class="button outline">Save cover photo</button></div>';
  const buttons = form.querySelector('.buttons');
  const save = buttons.querySelector('button');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'button outline';
  remove.textContent = 'Remove photo';
  if (meeting.cover_path) buttons.append(remove);
  card.append(form);
  const bucket = client.storage.from('meetup-covers');

  async function change(file) {
    save.disabled = remove.disabled = true;
    let uploaded = null;
    try {
      if (file) {
        const path = meeting.organizer_id+'/'+crypto.randomUUID();
        const upload = await preparePhotoUpload(file,{maxSide:1600});
        const {error} = await bucket.upload(path,upload,{contentType:upload.type});
        if (error) throw error;
        uploaded = path;
      }
      const {data,error} = await client.rpc('set_meetup_cover',{
        p_meetup:meeting.id,p_previous:meeting.cover_path,p_cover:uploaded,
      });
      if (error || !data) throw error || new Error('Cover changed');
      uploaded = null;
      if (meeting.cover_path) await bucket.remove([meeting.cover_path]).catch(()=>{});
      await reload();
    } catch {
      status.textContent = 'Could not update the cover photo. Reload before trying again.';
    } finally {
      if (uploaded) await bucket.remove([uploaded]).catch(()=>{});
      save.disabled = remove.disabled = false;
    }
  }
  form.addEventListener('submit',event => {
    event.preventDefault();
    const file = form.querySelector('input').files[0];
    if (!file || !types.includes(file.type) || !file.size || file.size>limit) {
      status.textContent = 'Choose a JPG, PNG or WebP photo no larger than 4 MB.';
      return;
    }
    void change(file);
  });
  remove.addEventListener('click',()=>{if (window.confirm('Remove the public cover photo?')) void change(null);});
}
