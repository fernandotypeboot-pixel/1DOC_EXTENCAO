// Log local da extensão. Fica no chrome.storage.local, acessível mesmo depois
// que o service worker é encerrado. Nunca sai do navegador.

const CHAVE = 'debug1doc';
const LIMITE = 120;

let fila = Promise.resolve();

export function registrarDebug(origem, dados) {
  fila = fila.then(async () => {
    try {
      const atual = await chrome.storage.local.get(CHAVE);
      const lista = Array.isArray(atual[CHAVE]) ? atual[CHAVE] : [];
      lista.push({ em: new Date().toISOString(), origem, dados });
      if (lista.length > LIMITE) lista.splice(0, lista.length - LIMITE);
      await chrome.storage.local.set({ [CHAVE]: lista });
    } catch {
      // Debug nunca deve quebrar a extensão.
    }
  }).catch(() => {});
  return fila;
}

export async function lerDebug() {
  const atual = await chrome.storage.local.get(CHAVE);
  return Array.isArray(atual[CHAVE]) ? atual[CHAVE] : [];
}

export async function limparDebug() {
  await chrome.storage.local.remove(CHAVE);
}
