import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createPoeClient, registration, callback } from "./poe-oauth.js";
const config = { clientId: "test-client", contact: "dev@example.com" };
test("desktop authorization validates state, exchanges PKCE and reuses an in-memory token", async () => {
  let challenge,
    requests = 0,
    signins = 0,
    invalid;
  const open = async (url) => {
    signins++;
    const u = new URL(url);
    const q = u.searchParams;
    assert.equal(
      u.origin + u.pathname,
      "https://www.pathofexile.com/oauth/authorize",
    );
    assert.equal(q.get("redirect_uri"), callback);
    assert.equal(q.get("scope"), "account:characters");
    assert.equal(q.get("code_challenge_method"), "S256");
    challenge = q.get("code_challenge");
    invalid = (await fetch(callback + "?state=wrong&code=no")).status;
    await fetch(callback + "?state=" + q.get("state") + "&code=test-code");
  };
  const client = createPoeClient(async (url, opts) => {
    requests++;
    if (opts.method === "POST") {
      assert.equal(url, "https://www.pathofexile.com/oauth/token");
      assert.equal(opts.body.get("code"), "test-code");
      assert.equal(opts.body.has("client_secret"), false);
      assert.equal(
        createHash("sha256")
          .update(opts.body.get("code_verifier"))
          .digest("base64url"),
        challenge,
      );
      return Response.json({
        access_token: "test-token",
        scope: "account:characters",
        expires_in: 36000,
        token_type: "bearer",
      });
    }
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    assert.equal(url, "https://api.pathofexile.com/character/poe2/TestOne");
    return Response.json({ character: { name: "TestOne" } });
  });
  for (let i = 0; i < 2; i++) {
    const result = await client(
      "TestOne",
      config,
      open,
      AbortSignal.timeout(5000),
    );
    assert.equal(result.character.name, "TestOne");
  }
  assert.deepEqual([invalid, signins, requests], [400, 1, 3]);
});
test("denial, invalid setup and cancellation never exchange a token", async () => {
  const client = createPoeClient(async () =>
    assert.fail("Unexpected exchange"),
  );
  assert.throws(() => registration({}), /registered/);
  const denied = async (url) => {
    await fetch(
      callback +
        "?error=access_denied&state=" +
        new URL(url).searchParams.get("state"),
    );
  };
  await assert.rejects(
    client("TestOne", config, denied, AbortSignal.timeout(5000)),
    /declined/,
  );
  const cancel = new AbortController();
  await assert.rejects(
    client("TestOne", config, () => cancel.abort(), cancel.signal),
    /cancelled/,
  );
});
