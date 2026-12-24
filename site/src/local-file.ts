export const localKey = import.meta.env.MODE === 'local-cli' && location.hostname === '127.0.0.1'
  ? /^#local=([a-f0-9]{64})$/.exec(location.hash)?.[1] : undefined;

export async function localDocument(save?: { revision: string; xml: string }) {
  if (!localKey) throw new Error('Local session unavailable');
  const headers = new Headers({ Authorization: 'Bearer ' + localKey });
  if (save) headers.set('If-Match', '"' + save.revision + '"');
  const response = await fetch('/document', {
    method: save ? 'PUT' : 'GET', headers, body: save?.xml, redirect: 'error', cache: 'no-store',
  });
  if (response.status === 409) throw new Error('File changed on disk or busy. Download a copy before reloading.');
  if (!response.ok) throw new Error('Local file unavailable. Check the terminal session.');
  return response.json() as Promise<{ xml: string; name: string; revision: string }>;
}
