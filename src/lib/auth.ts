import {
  AuthenticationDetails,
  CognitoUser,
  CognitoUserPool,
  type CognitoUserSession,
} from "amazon-cognito-identity-js";
import { isDemoMode } from "@/demo/mode";

/**
 * Autenticación de la dueña con Amazon Cognito (SRP).
 * Solo se usan los valores PÚBLICOS del pool/cliente (no hay secretos en el
 * navegador); la autorización real se valida en el servidor (API Gateway
 * JWT authorizer) antes de tocar la agenda.
 *
 * Modo demo (NEXT_PUBLIC_DEMO_MODE=true): no hay Cognito; se usa un token
 * ficticio y las rutas /api/** del propio Next no exigen autorización.
 */

const userPoolId = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID;
const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;

/** Token ficticio del modo demo (nunca viaja a ningún backend real). */
const DEMO_ID_TOKEN = "demo-token";

export function isAuthConfigured(): boolean {
  if (isDemoMode()) return true;
  return Boolean(userPoolId && clientId);
}

function getPool(): CognitoUserPool {
  if (!userPoolId || !clientId) {
    throw new Error(
      "Falta configuración de Cognito (NEXT_PUBLIC_COGNITO_USER_POOL_ID / CLIENT_ID).",
    );
  }
  return new CognitoUserPool({ UserPoolId: userPoolId, ClientId: clientId });
}

export function signIn(email: string, password: string): Promise<string> {
  if (isDemoMode()) return Promise.resolve(DEMO_ID_TOKEN);
  return new Promise((resolve, reject) => {
    const user = new CognitoUser({ Username: email, Pool: getPool() });
    const details = new AuthenticationDetails({ Username: email, Password: password });
    user.authenticateUser(details, {
      onSuccess: (session) => {
        const token = session.getIdToken().getJwtToken();
        if (token) resolve(token);
        else reject(new Error("No se pudo obtener el token de sesión."));
      },
      onFailure: (error) => {
        reject(new Error(error?.message ?? "No se pudo iniciar sesión."));
      },
      newPasswordRequired: () => {
        reject(
          new Error(
            "Debes cambiar tu contraseña temporal antes de continuar (cambiala en Cognito).",
          ),
        );
      },
    });
  });
}

/** Devuelve un idToken válido, refrescando la sesión si es necesario. */
export async function getCurrentIdToken(): Promise<string | null> {
  if (isDemoMode()) return DEMO_ID_TOKEN;
  if (!isAuthConfigured()) return null;
  const user = getPool().getCurrentUser();
  if (!user) return null;
  return new Promise((resolve) => {
    user.getSession((error: Error | null, session: CognitoUserSession | null) => {
      if (error || !session?.isValid()) {
        resolve(null);
        return;
      }
      resolve(session.getIdToken().getJwtToken() ?? null);
    });
  });
}

export function signOut(): void {
  if (isDemoMode()) return;
  if (!isAuthConfigured()) return;
  getPool().getCurrentUser()?.signOut();
}
