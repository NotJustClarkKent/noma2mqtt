/** Credentials needed to authenticate against Ayla (OEM app creds + the user login). */
export interface CloudCredentials {
  appId: string;
  appSecret: string; // OEM secret — keep out of any public commit
  email: string;
  password: string;
}

/** The token pair from sign_in / refresh (access token carries ~24h). */
export interface CloudTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/** A device as reported by devices.json (only the fields this project uses). */
export interface CloudDevice {
  dsn: string;
  model: string;
  oemModel: string;
  lanIp: string | null;
  connectionStatus: string; // 'Online' | 'Offline' | ...
  name: string;
}
