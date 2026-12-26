// Adapt Vercel-style (req, res) handlers to Netlify Functions.
function adapt(handler) {
  return async (event) => {
    let status = 200, body = '';
    const res = {
      status(code) { status = code; return this; },
      send(text) { body = String(text ?? ''); return this; },
      json(obj) { body = JSON.stringify(obj); return this; },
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
    return { statusCode: status, body };
  };
}
module.exports = { adapt };
