// Adapt Vercel-style (req, res) handlers to Netlify Functions.
function adapt(handler) {
  return async (event) => {
    let status = 200, body = ''; const headers = {};
    const res = {
      status(code) { status = code; return this; },
      send(text) { body = String(text ?? ''); return this; },
      json(obj) { body = JSON.stringify(obj); return this; },
      setHeader(k, v) { headers[k] = v; return this; },
    };
    let parsed = {};
    try { parsed = event.body ? JSON.parse(event.body) : {}; } catch (e) { parsed = {}; }
    const req = {
      method: event.httpMethod,
      body: parsed,
      query: event.queryStringParameters || {},
      headers: event.headers || {},
    };
    await handler(req, res);
    return { statusCode: status, body, headers };
  };
}
module.exports = { adapt };
