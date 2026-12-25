import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";

export const callback = "http://127.0.0.1:41739/callback";
const scope = "account:characters";
const random = () => randomBytes(32).toString("base64url");

export function registration(config) {
  const { clientId, contact } = config ?? {};
  if (
    typeof clientId !== "string" ||
    !/^[a-zA-Z0-9._-]{1,100}$/.test(clientId) ||
    typeof contact !== "string" ||
    !/^[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(contact)
  )
    throw Error(
      "Enter the registered Simply Poe2 Campaign public client ID and developer contact email.",
    );
  return { clientId, contact };
}

async function authorize(params, open, signal) {
  const state = random();
  const verifier = random();
  const query = new URLSearchParams({
    ...params,
    state,
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const redirect = new URL(callback);
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(180000)]);
  const server = createServer();
  let cancel;
  try {
    const code = await new Promise((resolve, reject) => {
      cancel = () => reject(Error("Authorization cancelled or expired."));
      if (timeout.aborted) return cancel();
      timeout.addEventListener("abort", cancel, { once: true });
      server.on("request", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Connection", "close");
        if (
          req.method !== "GET" ||
          req.headers.host !== redirect.host ||
          !req.url.startsWith(redirect.pathname + "?")
        )
          return res.writeHead(404).end();
        const args = new URLSearchParams(
          req.url.slice(redirect.pathname.length + 1),
        );
        if (args.get("state") !== state)
          return res.writeHead(400).end("Invalid request.");
        if (!args.get("code") || args.has("error")) {
          res.end("Authorization declined. Return to Simply Poe2 Campaign.");
          return reject(Error("Character access was declined."));
        }
        res.end(
          "Authorization received. Return to Simply Poe2 Campaign for the sync result.",
        );
        resolve(args.get("code"));
      });
      server.once("error", () =>
        reject(Error("Cannot open the local sign-in callback on port 41739.")),
      );
      server.listen(Number(redirect.port), redirect.hostname, () => {
        if (!timeout.aborted)
          Promise.resolve()
            .then(() =>
              open("https://www.pathofexile.com/oauth/authorize?" + query),
            )
            .catch(() => reject(Error("Unable to open the sign-in page.")));
      });
    });
    return { code, code_verifier: verifier };
  } finally {
    timeout.removeEventListener("abort", cancel);
    server.close();
    server.closeIdleConnections();
  }
}

// Keep only a short-lived access token in the main process. Never persist
// the browser callback, refresh token, or the character's inventory.
export function createPoeClient(request = fetch) {
  let session,
    retryAt = 0;
  return async function getCharacter(name, config, open, signal) {
    const { clientId, contact } = registration(config);
    if (Date.now() < retryAt)
      throw Error("GGG rate limit active. Try again later.");
    const headers = {
      "User-Agent":
        "OAuth " +
        clientId +
        "/1.1.0 (contact: " +
        contact +
        ") SimplyPoe2Campaign",
    };
    async function json(url, opts) {
      const response = await request(url, {
        ...opts,
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      }).catch(() => {
        throw Error("Path of Exile request interrupted. Please retry.");
      });
      if (response.status === 429)
        retryAt =
          Date.now() +
          Math.max(1, Number(response.headers.get("retry-after")) || 60) * 1000;
      if (response.status === 401) session = null;
      if (!response.ok)
        throw Error(
          response.status === 404
            ? "Character not found on this account."
            : "Path of Exile returned HTTP " +
                response.status +
                ". Check registration and access.",
        );
      return response.json().catch(() => {
        throw Error("Invalid Path of Exile response.");
      });
    }
    if (
      !session ||
      session.clientId !== clientId ||
      Date.now() >= session.expires
    ) {
      const params = { client_id: clientId, redirect_uri: callback, scope };
      const grant = await authorize(params, open, signal);
      const result = await json("https://www.pathofexile.com/oauth/token", {
        method: "POST",
        headers,
        body: new URLSearchParams({
          ...params,
          ...grant,
          grant_type: "authorization_code",
        }),
      });
      if (
        !result?.access_token ||
        result.token_type?.toLowerCase() !== "bearer" ||
        result.scope !== scope ||
        !(result.expires_in > 0)
      )
        throw Error("GGG did not grant the requested character access.");
      session = {
        clientId,
        token: result.access_token,
        expires: Date.now() + result.expires_in * 1000 - 30000,
      };
    }
    return json(
      "https://api.pathofexile.com/character/poe2/" + encodeURIComponent(name),
      { headers: { ...headers, Authorization: "Bearer " + session.token } },
    );
  };
}
