// Any /api address that no route answers: a plain 404 in JSON for every method, never the home page's HTML.
const nope = () => Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
export const GET = nope, POST = nope, PUT = nope, PATCH = nope, DELETE = nope, HEAD = nope, OPTIONS = nope;
