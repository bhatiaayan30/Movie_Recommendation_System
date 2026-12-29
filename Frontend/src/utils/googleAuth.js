export const GOOGLE_SCRIPT_URL = "https://accounts.google.com/gsi/client";
export const GOOGLE_PLACEHOLDER_CLIENT_ID = "your-google-web-client-id.apps.googleusercontent.com";
const GOOGLE_CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/;

function stripMatchingQuotes(value) {
  if (value.length >= 2 && value[0] === value[value.length - 1] && (value[0] === '"' || value[0] === "'")) {
    return value.slice(1, -1).trim();
  }
  return value;
}

export function normalizeGoogleClientId(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = stripMatchingQuotes(raw.trim());
  if (!cleaned || cleaned.toLowerCase() === GOOGLE_PLACEHOLDER_CLIENT_ID) return "";
  if (!GOOGLE_CLIENT_ID_PATTERN.test(cleaned)) return "";
  return cleaned;
}

export function getGoogleClientState(raw) {
  if (typeof raw !== "string") return "missing";
  const cleaned = stripMatchingQuotes(raw.trim());
  if (!cleaned) return "missing";
  if (cleaned.toLowerCase() === GOOGLE_PLACEHOLDER_CLIENT_ID) return "placeholder";
  if (!GOOGLE_CLIENT_ID_PATTERN.test(cleaned)) return "invalid";
  return "ready";
}

export function computeGoogleButtonWidth(containerWidth) {
  const numeric = Number(containerWidth);
  if (!Number.isFinite(numeric) || numeric <= 0) return 400;
  return Math.max(200, Math.min(400, Math.floor(numeric)));
}

export function createGoogleIdInitializer() {
  let initializedClientId = "";
  let activeCallback = null;

  return {
    initialize(googleIdApi, clientId, callback) {
      activeCallback = callback;
      if (initializedClientId === clientId) return false;
      googleIdApi.initialize({
        client_id: clientId,
        callback: (response) => {
          if (typeof activeCallback === "function") activeCallback(response);
        },
      });
      initializedClientId = clientId;
      return true;
    },
    clearCallback(callback) {
      if (activeCallback === callback) activeCallback = null;
    },
    reset() {
      initializedClientId = "";
      activeCallback = null;
    },
  };
}

export const googleIdInitializer = createGoogleIdInitializer();

export function loadGoogleIdentityScript({
  windowRef = typeof window !== "undefined" ? window : null,
  documentRef = typeof document !== "undefined" ? document : null,
  timeoutMs = 10_000,
} = {}) {
  if (windowRef?.google?.accounts?.id) {
    return Promise.resolve(windowRef.google.accounts.id);
  }
  if (!documentRef?.head || !documentRef?.createElement) {
    return Promise.reject(new Error("Google sign-in is unavailable in this environment."));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let script = documentRef.querySelector('script[data-movzen-google="true"]');
    const timer = windowRef?.setTimeout
      ? windowRef.setTimeout(() => {
          cleanup();
          script?.remove();
          fail(new Error("Google sign-in timed out while loading."));
        }, timeoutMs)
      : null;

    const cleanup = () => {
      if (timer !== null && windowRef?.clearTimeout) windowRef.clearTimeout(timer);
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const onLoad = () => {
      cleanup();
      if (windowRef?.google?.accounts?.id) {
        if (!settled) {
          settled = true;
          resolve(windowRef.google.accounts.id);
        }
      } else {
        script?.remove();
        fail(new Error("Google sign-in loaded without initializing."));
      }
    };

    const onError = () => {
      cleanup();
      script?.remove();
      fail(new Error("Google sign-in script failed to load."));
    };

    if (!script) {
      script = documentRef.createElement("script");
      script.src = GOOGLE_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.dataset.movzenGoogle = "true";
      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);
      documentRef.head.appendChild(script);
    } else {
      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);
    }
  });
}
