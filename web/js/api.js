const token = document.querySelector('meta[name="panel-token"]').content;

export async function api(method, path, body) {
  const headers = {};
  if (method !== 'GET') headers['X-Panel-Token'] = token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const isJson = (response.headers.get('Content-Type') || '').includes('application/json');
  const payload = isJson ? await response.json() : await response.text();
  if (!response.ok) {
    throw new Error((isJson && payload.error) || `${response.status} ${response.statusText}`);
  }
  return payload;
}

export const apiGet = (path) => api('GET', path);
export const apiPost = (path, body) => api('POST', path, body ?? {});
