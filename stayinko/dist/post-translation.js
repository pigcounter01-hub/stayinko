export async function translatePost(text, targetLanguage, browserTranslator = globalThis.Translator, onProgress = () => {}) {
  if (!browserTranslator) return {status:'unavailable'};
  const options = {sourceLanguage:targetLanguage === 'ko' ? 'en' : 'ko',targetLanguage};
  let translator;
  try {
    if (await browserTranslator.availability(options) === 'unavailable') return {status:'unavailable'};
    translator = await browserTranslator.create({...options,monitor(monitor) {
      monitor.addEventListener('downloadprogress',event=>onProgress(Math.round(event.loaded*100)));
    }});
    return {status:'translated',text:await translator.translate(text)};
  } catch {
    return {status:'failed'};
  } finally {
    translator?.destroy();
  }
}

export function mountPostTranslation(container, language, t) {
  container.addEventListener('click',async event=>{
    const button = event.target.closest('[data-translate-post]');
    if (!button) return;
    const panel = button.parentElement;
    const output = panel.querySelector('output');
    const source = panel.previousElementSibling.textContent;
    if (output.dataset.translated) {
      output.hidden = !output.hidden;
      button.setAttribute('aria-expanded',String(!output.hidden));
      button.textContent = t(output.hidden ? 'Show translation' : 'Hide translation');
      return;
    }
    button.disabled = true;
    output.hidden = false;
    button.setAttribute('aria-expanded','true');
    output.textContent = t('Preparing translation…');
    try {
      const result = await translatePost(source,language,globalThis.Translator,percent=>{
        output.textContent = t('Downloading translation model…')+' '+percent+'%';
      });
      if (result.status === 'translated' && result.text.trim() !== source.trim()) {
        output.dataset.translated = 'true';
        output.lang = language;
        output.textContent = result.text;
        button.textContent = t('Hide translation');
      } else {
        output.textContent = t({
          translated:'No translated text was returned for this post.',
          unavailable:'English–Korean translation is unavailable in this browser.',
          failed:'Translation could not finish. Try again.',
        }[result.status]);
      }
    } finally {
      button.disabled = false;
    }
  });
}
