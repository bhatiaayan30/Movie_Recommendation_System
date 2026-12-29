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

export function getGoogleButtonOptions({ isSignup = false, theme = "dark", containerWidth } = {}) {
  return {
    type: "standard",
    theme: theme === "light" ? "outline" : "filled_black",
    size: "large",
    shape: "rectangular",
    text: isSignup ? "signup_with" : "signin_with",
    width: computeGoogleButtonWidth(containerWidth),
    logo_alignment: "center",
  };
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

export function loadGoogleOAuthScript({
  windowRef = typeof window !== "undefined" ? window : null,
  documentRef = typeof document !== "undefined" ? document : null,
  timeoutMs = 10_000,
} = {}) {
  if (windowRef?.google?.accounts?.oauth2) {
    return Promise.resolve(windowRef.google.accounts.oauth2);
  }
  return loadGoogleIdentityScript({ windowRef, documentRef, timeoutMs }).then(() => {
    if (windowRef?.google?.accounts?.oauth2) {
      return windowRef.google.accounts.oauth2;
    }
    throw new Error("Google OAuth sign-in loaded without initializing.");
  });
}

export function createGoogleTokenRequester() {
  let initializedClientId = "";
  let tokenClient = null;
  let activeHandlers = null;

  return {
    prepare(oauth2Api, clientId) {
      if (tokenClient && initializedClientId === clientId) return tokenClient;
      tokenClient = oauth2Api.initTokenClient({
        client_id: clientId,
        scope: "openid email profile",
        callback: (response) => {
          const handlers = activeHandlers;
          activeHandlers = null;
          if (!handlers) return;
          if (response?.error) {
            handlers.onError(new Error(response.error_description || "Google sign-in could not be completed. Please try again."));
            return;
          }
          const accessToken = typeof response?.access_token === "string" ? response.access_token.trim() : "";
          if (!accessToken) {
            handlers.onError(new Error("Google did not return a sign-in token. Please try again."));
            return;
          }
          handlers.onToken(accessToken);
        },
        error_callback: (error) => {
          const handlers = activeHandlers;
          activeHandlers = null;
          if (!handlers) return;
          if (error?.type === "popup_closed") {
            handlers.onCancel();
            return;
          }
          if (error?.type === "popup_failed_to_open") {
            handlers.onError(new Error("Your browser blocked the Google sign-in popup. Allow popups for this site and try again."));
            return;
          }
          handlers.onError(new Error("Google sign-in was interrupted. Please try again."));
        },
      });
      initializedClientId = clientId;
      return tokenClient;
    },
    request(handlers) {
      if (!tokenClient) {
        handlers?.onError?.(new Error("Google sign-in is still loading. Please try again in a moment."));
        return false;
      }
      activeHandlers = handlers;
      tokenClient.requestAccessToken();
      return true;
    },
    cancel() {
      activeHandlers = null;
    },
    reset() {
      initializedClientId = "";
      tokenClient = null;
      activeHandlers = null;
    },
  };
}

export const googleTokenRequester = createGoogleTokenRequester();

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
