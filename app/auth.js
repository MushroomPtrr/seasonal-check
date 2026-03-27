// MSAL configuration — replace placeholders before deploying
const MSAL_CONFIG = {
  auth: {
    clientId: 'SEASONAL_CHECK_CLIENT_ID',
    authority: 'https://login.microsoftonline.com/microsoft.onmicrosoft.com',
    redirectUri: window.location.origin,
  },
  cache: {
    cacheLocation: 'sessionStorage',
    storeAuthStateInCookie: false,
  },
};

// Scope to acquire a token for the Agora MCP server
const AGORA_SCOPES = ['api://AGORA_CLIENT_ID/.default'];

const msalInstance = new msal.PublicClientApplication(MSAL_CONFIG);

let _account = null;

/**
 * Must be called on page load.
 * Handles any redirect response and returns the active account.
 * Triggers a login redirect if no account is present.
 */
export async function initialize() {
  await msalInstance.initialize();
  const response = await msalInstance.handleRedirectPromise();

  if (response?.account) {
    _account = response.account;
  } else {
    const accounts = msalInstance.getAllAccounts();
    if (accounts.length > 0) {
      _account = accounts[0];
    } else {
      // No account — redirect to Microsoft login
      await msalInstance.loginRedirect({ scopes: ['openid', 'profile'] });
      return null; // page will redirect, never reached
    }
  }

  return _account;
}

export function getAccount() {
  return _account;
}

/**
 * Acquires an access token scoped to the Agora MCP server.
 * Tries silent first; falls back to popup on interaction required.
 */
export async function getAgoraToken() {
  if (!_account) throw new Error('Not signed in');

  const request = { scopes: AGORA_SCOPES, account: _account };

  try {
    const result = await msalInstance.acquireTokenSilent(request);
    return result.accessToken;
  } catch (err) {
    if (err instanceof msal.InteractionRequiredAuthError) {
      const result = await msalInstance.acquireTokenPopup(request);
      return result.accessToken;
    }
    throw err;
  }
}

export async function signOut() {
  await msalInstance.logoutRedirect({ account: _account });
}
