import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  GOOGLE_PLACEHOLDER_CLIENT_ID,
  GOOGLE_SCRIPT_URL,
  computeGoogleButtonWidth,
  createGoogleIdInitializer,
  createGoogleTokenRequester,
  getGoogleButtonOptions,
  getGoogleClientState,
  loadGoogleIdentityScript,
  loadGoogleOAuthScript,
  normalizeGoogleClientId,
} from "../src/utils/googleAuth.js";

const VALID_CLIENT_ID = "1234567890-abcdef123456.apps.googleusercontent.com";

function createFakeDom({ existingScript = null, scriptBehavior = "load" } = {}) {
  let currentScript = existingScript;
  const listeners = new Map();
  let removed = false;
  const windowRef = {
    google: undefined,
    setTimeout(fn, _ms) {
      this._timeoutFn = fn;
      return 1;
    },
    clearTimeout() {
      this._timeoutCleared = true;
    },
    triggerTimeout() {
      this._timeoutFn?.();
    },
  };

  const makeScript = () => {
    const el = {
      src: "",
      async: false,
      defer: false,
      dataset: {},
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type) {
        for (const fn of [...(listeners.get(type) || [])]) fn();
      },
      remove() {
        removed = true;
        if (currentScript === el) currentScript = null;
      },
    };
    return el;
  };

  const documentRef = {
    querySelector(selector) {
      return selector === 'script[data-movzen-google="true"]' ? currentScript : null;
    },
    createElement(tag) {
      assert.equal(tag, "script");
      return makeScript();
    },
    head: {
      appendChild(el) {
        currentScript = el;
        if (scriptBehavior === "load") {
          queueMicrotask(() => {
            windowRef.google = { accounts: { id: { initialize() {}, renderButton() {} } } };
            el.dispatch("load");
          });
        } else if (scriptBehavior === "load-without-api") {
          queueMicrotask(() => el.dispatch("load"));
        } else if (scriptBehavior === "error") {
          queueMicrotask(() => el.dispatch("error"));
        }
      },
    },
  };

  return {
    windowRef,
    documentRef,
    wasRemoved: () => removed,
    getScript: () => currentScript,
  };
}

test("normalizeGoogleClientId and getGoogleClientState validate client IDs strictly", () => {
  assert.equal(normalizeGoogleClientId(VALID_CLIENT_ID), VALID_CLIENT_ID);
  assert.equal(normalizeGoogleClientId(`  "${VALID_CLIENT_ID}"  `), VALID_CLIENT_ID);
  assert.equal(normalizeGoogleClientId(`'${VALID_CLIENT_ID}'`), VALID_CLIENT_ID);
  assert.equal(getGoogleClientState(VALID_CLIENT_ID), "ready");

  assert.equal(normalizeGoogleClientId(""), "");
  assert.equal(normalizeGoogleClientId(null), "");
  assert.equal(getGoogleClientState(""), "missing");
  assert.equal(getGoogleClientState("   "), "missing");

  assert.equal(normalizeGoogleClientId(GOOGLE_PLACEHOLDER_CLIENT_ID), "");
  assert.equal(getGoogleClientState(GOOGLE_PLACEHOLDER_CLIENT_ID), "placeholder");

  assert.equal(normalizeGoogleClientId("GOCSPX-do-not-put-secret-here"), "");
  assert.equal(getGoogleClientState("GOCSPX-do-not-put-secret-here"), "invalid");
  assert.equal(getGoogleClientState("bad client id.apps.googleusercontent.com"), "invalid");
});

test("computeGoogleButtonWidth clamps to GIS integer bounds [200, 400]", () => {
  assert.equal(computeGoogleButtonWidth(0), 400);
  assert.equal(computeGoogleButtonWidth(undefined), 400);
  assert.equal(computeGoogleButtonWidth(Number.NaN), 400);
  assert.equal(computeGoogleButtonWidth(-10), 400);
  assert.equal(computeGoogleButtonWidth(120), 200);
  assert.equal(computeGoogleButtonWidth(319.9), 319);
  assert.equal(computeGoogleButtonWidth(520), 400);
});

test("getGoogleButtonOptions adapts theme, text, and width cleanly", () => {
  assert.deepEqual(getGoogleButtonOptions({ isSignup: false, theme: "dark", containerWidth: 424 }), {
    type: "standard",
    theme: "filled_black",
    size: "large",
    shape: "rectangular",
    text: "signin_with",
    width: 400,
    logo_alignment: "center",
  });
  assert.deepEqual(getGoogleButtonOptions({ isSignup: true, theme: "light", containerWidth: 320.6 }), {
    type: "standard",
    theme: "outline",
    size: "large",
    shape: "rectangular",
    text: "signup_with",
    width: 320,
    logo_alignment: "center",
  });
});

test("createGoogleIdInitializer initializes once per client ID and dispatches to latest callback", () => {
  const initializer = createGoogleIdInitializer();
  const initCalls = [];
  let registeredCallback = null;
  const googleIdApi = {
    initialize(config) {
      initCalls.push(config.client_id);
      registeredCallback = config.callback;
    },
  };

  const received = [];
  const cb1 = (res) => received.push(["cb1", res.credential]);
  const cb2 = (res) => received.push(["cb2", res.credential]);

  assert.equal(initializer.initialize(googleIdApi, VALID_CLIENT_ID, cb1), true);
  assert.equal(initializer.initialize(googleIdApi, VALID_CLIENT_ID, cb2), false);
  assert.deepEqual(initCalls, [VALID_CLIENT_ID]);

  registeredCallback({ credential: "tok-1" });
  assert.deepEqual(received, [["cb2", "tok-1"]]);

  // Clearing old callback must not erase the active callback.
  initializer.clearCallback(cb1);
  registeredCallback({ credential: "tok-2" });
  assert.deepEqual(received, [["cb2", "tok-1"], ["cb2", "tok-2"]]);

  // Clearing active callback stops stale invocations.
  initializer.clearCallback(cb2);
  registeredCallback({ credential: "tok-3" });
  assert.equal(received.length, 2);

  // Changing client ID triggers re-initialization.
  assert.equal(initializer.initialize(googleIdApi, "999-other.apps.googleusercontent.com", cb1), true);
  assert.equal(initCalls.length, 2);
});

test("loadGoogleIdentityScript resolves when GIS loads and reuses existing window API", async () => {
  const { windowRef, documentRef, getScript } = createFakeDom({ scriptBehavior: "load" });
  const api = await loadGoogleIdentityScript({ windowRef, documentRef });
  assert.equal(api, windowRef.google.accounts.id);
  assert.equal(getScript().src, GOOGLE_SCRIPT_URL);
  assert.equal(getScript().dataset.movzenGoogle, "true");

  // Re-calling resolves immediately without appending another script.
  const apiAgain = await loadGoogleIdentityScript({ windowRef, documentRef });
  assert.equal(apiAgain, api);
});

test("loadGoogleIdentityScript rejects and removes failed, empty, or timed-out scripts", async () => {
  const errorDom = createFakeDom({ scriptBehavior: "error" });
  await assert.rejects(() => loadGoogleIdentityScript({ windowRef: errorDom.windowRef, documentRef: errorDom.documentRef }));
  assert.equal(errorDom.wasRemoved(), true);

  const emptyDom = createFakeDom({ scriptBehavior: "load-without-api" });
  await assert.rejects(() => loadGoogleIdentityScript({ windowRef: emptyDom.windowRef, documentRef: emptyDom.documentRef }));
  assert.equal(emptyDom.wasRemoved(), true);

  const timeoutDom = createFakeDom({ scriptBehavior: "hang" });
  const promise = loadGoogleIdentityScript({ windowRef: timeoutDom.windowRef, documentRef: timeoutDom.documentRef, timeoutMs: 50 });
  timeoutDom.windowRef.triggerTimeout();
  await assert.rejects(() => promise, /timed out/i);
  assert.equal(timeoutDom.wasRemoved(), true);
});

test("cross-origin sign-in uses the rotated response token for logout without reloading", async t => {
  const auth = await import("../src/api/auth.js?rotation");
  const previous = globalThis.document;
  globalThis.document = { cookie: "" };
  t.after(() => { globalThis.document = previous; });
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url, options.headers["X-CSRFToken"]]);
    const token = url.endsWith("/session/") ? "guest" : "rotated";
    return Response.json({ authenticated: url.endsWith("/login/") }, { headers: { "X-CSRFToken": token } });
  });
  await auth.signInWithEmail("viewer@example.test", "test-password");
  await auth.signOutFromAccount();
  assert.deepEqual(requests, [
    ["/api/auth/session/", undefined],
    ["/api/auth/login/", "guest"],
    ["/api/auth/logout/", "rotated"],
  ]);
});

test("signInWithGoogle retries once on non-JSON 403 CSRF failure and does not retry JSON 401/409/403", async () => {
  const prevFetch = globalThis.fetch;
  const prevDocument = globalThis.document;
  try {
    globalThis.document = { cookie: "" };
    const authModule = await import("../src/api/auth.js");

    // Case 1: HTML 403 triggers a single CSRF refresh and retry -> 200 OK
    const calls = [];
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url, method: options.method || "GET", csrf: options.headers?.["X-CSRFToken"] || "" });
      if (url.endsWith("/auth/session/")) {
        const token = calls.filter((c) => c.url.endsWith("/auth/session/")).length === 1 ? "stale-csrf" : "fresh-csrf";
        return new Response(JSON.stringify({ authenticated: false, user: null, role: "guest" }), {
          status: 200,
          headers: { "content-type": "application/json", "X-CSRFToken": token },
        });
      }
      if (options.headers?.["X-CSRFToken"] === "stale-csrf") {
        return new Response("<html>CSRF verification failed</html>", {
          status: 403,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response(JSON.stringify({ authenticated: true, user: { id: "u1", email: "a@example.com" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const result = await authModule.signInWithGoogle("id-token-123");
    assert.equal(result.authenticated, true);
    assert.equal(calls.filter((c) => c.url.endsWith("/auth/google/")).length, 2);
    assert.equal(calls.at(-1).csrf, "fresh-csrf");

    // Case 2: JSON 409 conflict does NOT retry
    let googlePosts = 0;
    globalThis.fetch = async (url) => {
      if (url.endsWith("/auth/google/")) {
        googlePosts += 1;
        return new Response(JSON.stringify({ detail: "Conflict" }), {
          status: 409,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    };
    await assert.rejects(() => authModule.signInWithGoogle("id-token-123"), /Conflict/);
    assert.equal(googlePosts, 1);

    // Case 3: JSON 403 (inactive account) does NOT retry
    let inactivePosts = 0;
    globalThis.fetch = async (url) => {
      if (url.endsWith("/auth/google/")) {
        inactivePosts += 1;
        return new Response(JSON.stringify({ detail: "This account is inactive." }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    };
    await assert.rejects(() => authModule.signInWithGoogle("id-token-123"), /inactive/i);
    assert.equal(inactivePosts, 1);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.document = prevDocument;
  }
});

test("vercel.json configures CSP and COOP headers compatible with Google Sign-In", () => {
  const vercelConfig = JSON.parse(fs.readFileSync(path.resolve("vercel.json"), "utf8"));
  const headers = vercelConfig.headers[0].headers;
  const byKey = Object.fromEntries(headers.map((entry) => [entry.key, entry.value]));
  assert.equal(byKey["Cross-Origin-Opener-Policy"], "same-origin-allow-popups");
  assert.match(byKey["Content-Security-Policy"], /script-src[^;]*https:\/\/accounts\.google\.com/);
  assert.match(byKey["Content-Security-Policy"], /style-src[^;]*https:\/\/accounts\.google\.com/);
  assert.match(byKey["Content-Security-Policy"], /frame-src[^;]*https:\/\/accounts\.google\.com/);
});

test("createGoogleTokenRequester initializes once and handles token, cancel, popup-block, and error", () => {
  const requester = createGoogleTokenRequester();
  let initCount = 0;
  let capturedConfig = null;
  let requestCount = 0;
  const oauth2Api = {
    initTokenClient(config) {
      initCount += 1;
      capturedConfig = config;
      return {
        requestAccessToken() {
          requestCount += 1;
        },
      };
    },
  };

  requester.prepare(oauth2Api, VALID_CLIENT_ID);
  requester.prepare(oauth2Api, VALID_CLIENT_ID);
  assert.equal(initCount, 1);
  assert.equal(capturedConfig.client_id, VALID_CLIENT_ID);
  assert.equal(capturedConfig.scope, "openid email profile");

  const events = [];
  const handlers = {
    onToken: (tok) => events.push(["token", tok]),
    onCancel: () => events.push(["cancel"]),
    onError: (err) => events.push(["error", err.message]),
  };

  assert.equal(requester.request(handlers), true);
  capturedConfig.callback({ access_token: "  ya29.abc  " });
  assert.deepEqual(events, [["token", "ya29.abc"]]);

  requester.request(handlers);
  capturedConfig.error_callback({ type: "popup_closed" });
  assert.deepEqual(events.at(-1), ["cancel"]);

  requester.request(handlers);
  capturedConfig.error_callback({ type: "popup_failed_to_open" });
  assert.match(events.at(-1)[1], /popup/i);

  requester.request(handlers);
  capturedConfig.callback({ error: "access_denied", error_description: "Denied by user" });
  assert.deepEqual(events.at(-1), ["error", "Denied by user"]);

  // After cancel(), late callbacks are ignored.
  requester.request(handlers);
  requester.cancel();
  capturedConfig.callback({ access_token: "late" });
  assert.equal(events.length, 4);
  assert.equal(requestCount, 5);
});

test("loadGoogleOAuthScript reuses existing oauth2 API, loads when present, and rejects if missing", async () => {
  const existingWindow = { google: { accounts: { oauth2: { initTokenClient() {} } } } };
  const existingApi = await loadGoogleOAuthScript({ windowRef: existingWindow, documentRef: null });
  assert.equal(existingApi, existingWindow.google.accounts.oauth2);

  // When script loads with both id and oauth2 APIs:
  const okDom = createFakeDom({ scriptBehavior: "hang" });
  const origOkAppend = okDom.documentRef.head.appendChild.bind(okDom.documentRef.head);
  okDom.documentRef.head.appendChild = (el) => {
    origOkAppend(el);
    queueMicrotask(() => {
      okDom.windowRef.google = {
        accounts: {
          id: { initialize() {}, renderButton() {} },
          oauth2: { initTokenClient() {} },
        },
      };
      el.dispatch("load");
    });
  };
  const loadedApi = await loadGoogleOAuthScript({ windowRef: okDom.windowRef, documentRef: okDom.documentRef });
  assert.equal(loadedApi, okDom.windowRef.google.accounts.oauth2);

  // When script loads without oauth2:
  const missingDom = createFakeDom({ scriptBehavior: "load" });
  await assert.rejects(() => loadGoogleOAuthScript({ windowRef: missingDom.windowRef, documentRef: missingDom.documentRef }), /oauth|initializing/i);
});

test("signInWithGoogleAccessToken posts access_token to /auth/google/", async () => {
  const prevFetch = globalThis.fetch;
  const prevDocument = globalThis.document;
  try {
    globalThis.document = { cookie: "csrftoken=tok-xyz" };
    let capturedBody = null;
    let capturedUrl = "";
    globalThis.fetch = async (url, options = {}) => {
      capturedUrl = url;
      capturedBody = JSON.parse(options.body);
      return new Response(JSON.stringify({ authenticated: true, user: { id: "u2", email: "b@example.com" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const authModule = await import("../src/api/auth.js");
    const result = await authModule.signInWithGoogleAccessToken("ya29.test-token");
    assert.equal(result.authenticated, true);
    assert.ok(capturedUrl.endsWith("/auth/google/"));
    assert.deepEqual(capturedBody, { access_token: "ya29.test-token" });
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.document = prevDocument;
  }
});
