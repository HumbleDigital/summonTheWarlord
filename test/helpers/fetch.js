import { jest } from "@jest/globals";

/**
 * Replace global.fetch with a router: handler(url: URL, init) → { status, body }
 * where body is an object (sent as JSON) or a string (sent as plain text).
 */
export function installFetchMock(handler) {
  const calls = [];
  const fetchMock = jest.fn(async (input, init = {}) => {
    const url = new URL(String(input));
    const parsedBody = typeof init.body === "string" ? safeJson(init.body) : undefined;
    calls.push({ url, init, body: parsedBody });
    const { status = 200, body = "" } = (await handler(url, init, parsedBody)) ?? {};
    const isText = typeof body === "string";
    return new Response(isText ? body : JSON.stringify(body), {
      status,
      headers: { "Content-Type": isText ? "text/plain" : "application/json" },
    });
  });
  global.fetch = fetchMock;
  return { fetchMock, calls };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
