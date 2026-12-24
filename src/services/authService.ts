// src/services/authService.ts
import api from "../lib/api";

// ----------------------------------------------------------------------
// Rôles utilisateur (correspond à la table users)
// ----------------------------------------------------------------------
export const UserRole = {
  ADMIN: "admin",
  MANAGER: "manager",
  STOCK_MANAGER: "stock_manager",
  RECEPTIONIST: "receptioniste",
  CASHIER: "caisse",
  WAITER: "water",
  HOUSEKEEPING: "housekeeping",
  CROUPIER: "croupier",
  HOSTESS: "hotesse",
  WAITER: "serveur",
  CUISINE: "cuisine",
} as const;

export type UserRoleType = (typeof UserRole)[keyof typeof UserRole];

// ----------------------------------------------------------------------
// Validation du mot de passe
// ----------------------------------------------------------------------
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_VALIDATION_ERRORS = {
  EMPTY: "Le mot de passe ne peut pas être vide",
  TOO_SHORT: `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères`,
};

interface PasswordValidationResult {
  valid: boolean;
  error: string | null;
}

const validatePassword = (password: string | null | undefined): PasswordValidationResult => {
  if (!password || password.trim().length === 0) {
    return { valid: false, error: PASSWORD_VALIDATION_ERRORS.EMPTY };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { valid: false, error: PASSWORD_VALIDATION_ERRORS.TOO_SHORT };
  }
  return { valid: true, error: null };
};

// ----------------------------------------------------------------------
// Interface utilisateur
// ----------------------------------------------------------------------
export interface User {
  id: number;
  id_admin?: number;
  nom: string;
  prenom?: string;
  email: string;
  role: UserRoleType;
  actif: boolean;
  module?: string[];
  statut?: string;
  created_at?: string;
  date_creation?: string;
  updated_at?: string;
}

interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  user?: T;
  accessToken?: string;
  token?: string;
  refreshToken?: string;
  redirectTo?: string;
  error?: string;
}

// ----------------------------------------------------------------------
// AuthService
// ----------------------------------------------------------------------
class AuthService {
  private static currentUser: User | null = null;
  private static sessionInitialized = false;
  private static restorePromise: Promise<void> | null = null;

  // Fonction utilitaire robuste pour parser les modules peu importe leur format (JSON, tableau, string)
  static parseModules(mod: any): string[] {
    if (!mod) return [];
    if (Array.isArray(mod)) {
      return mod.map(m => (typeof m === 'object' && m !== null ? m.id : String(m))).filter(Boolean);
    }
    if (typeof mod === 'string') {
      try {
        const parsed = JSON.parse(mod);
        if (Array.isArray(parsed)) {
          return parsed.map(m => (typeof m === 'object' && m !== null ? m.id : String(m))).filter(Boolean);
        }
      } catch {
        return mod.split(',').map(s => s.trim()).filter(Boolean);
      }
    }
    return [];
  }

  static async login(email: string, mot_de_passe: string, rememberMe = false): Promise<{ user: User }> {
    let credentialsAccepted = false;
    try {
      const response = await api.post("/api/auth/login", {
        email,
        mot_de_passe,
        password: mot_de_passe,
        rememberMe,
      });
      credentialsAccepted = true;

      const containers: any[] = [];
      let payload: any = response.data;
      while (payload && typeof payload === "object" && !Array.isArray(payload) && !containers.includes(payload)) {
        containers.push(payload);
        payload = payload.data;
      }

      const findValue = (keys: string[]) => {
        for (const container of containers) {
          for (const key of keys) {
            if (container[key] !== undefined && container[key] !== null && container[key] !== "") {
              return container[key];
            }
          }
        }
        return undefined;
      };

      const user = findValue(["user", "agent", "utilisateur", "admin"])
        || containers.find((container) => container.email && (container.id_admin || container.id));
      const failedResponse = containers.find((container) => container.success === false);
      if (failedResponse) {
        throw new Error(
          failedResponse.error?.message
          || failedResponse.error
          || failedResponse.message
          || "Échec de la connexion"
        );
      }

      if (!user || typeof user !== "object") {
        throw new Error("La réponse du serveur ne contient pas le profil utilisateur.");
      }

      const accessToken = findValue(["accessToken", "token"]);
      if (typeof accessToken !== "string") {
        throw new Error("La réponse du serveur ne contient pas de jeton d'accès.");
      }

      this.clearAuthData();
      (rememberMe ? localStorage : sessionStorage).setItem("auth-token", accessToken);

      // Vérifier le jeton avec l'API avant d'ouvrir les routes protégées.
      const sessionResponse = await api.get("/api/auth/me");
      const sessionData = sessionResponse.data as ApiResponse<User>;
      const sessionUser = sessionData.user || sessionData.data;
      if (!sessionUser || typeof sessionUser !== "object") {
        throw new Error("Le serveur n'a pas confirmé la session après la connexion.");
      }

      const mappedUser = this.mapUser(sessionUser);
      this.currentUser = mappedUser;
      this.saveCachedUser(mappedUser);
      this.sessionInitialized = true;
      window.dispatchEvent(new Event("auth-change"));
      return { user: mappedUser };
    } catch (error: any) {
      if (credentialsAccepted && error.response?.status === 401) {
        this.clearAuthData();
        this.currentUser = null;
        this.sessionInitialized = true;
        window.dispatchEvent(new Event("auth-change"));
        throw new Error("Le login a réussi, mais l'API a rejeté le jeton d'accès. Vérifiez que le backend déployé utilise le même JWT_SECRET pour le login et les autres requêtes.");
      }
      throw this.handleError(error, "Erreur lors de la connexion");
    }
  }

  static restoreSession(): Promise<void> {
    if (this.restorePromise) return this.restorePromise;
    const cachedUser = this.getAccessToken() ? this.readCachedUser() : null;
    if (cachedUser) {
      this.currentUser = cachedUser;
      this.sessionInitialized = true;
      window.dispatchEvent(new Event('auth-change'));
    }
    const restoreRequest = (async () => {
      try {
        const response = await api.get("/api/auth/me");
        const data = response.data as ApiResponse<User>;
        const profileUser = data.user || data.data;
        if (!profileUser) throw new Error("Profil non trouvé");
        this.currentUser = this.mapUser(profileUser);
        this.saveCachedUser(this.currentUser);
      } catch (error: any) {
        const status = error.response?.status;
        if (status === 401 || status === 403) {
          this.clearAuthData();
          this.currentUser = null;
        } else if (!cachedUser) {
          this.currentUser = null;
        }
        if (status !== 401 && status !== 403) {
          console.error("Impossible de restaurer la session utilisateur :", error);
        }
      } finally {
        this.sessionInitialized = true;
        window.dispatchEvent(new Event("auth-change"));
        this.restorePromise = null;
      }
    })();
    this.restorePromise = restoreRequest;
    return restoreRequest;
  }

  static isSessionInitialized(): boolean {
    return this.sessionInitialized;
  }

  static async register(userData: {
    nom: string;
    prenom?: string;
    email: string;
    mot_de_passe: string;
    role?: string;
    module?: string[];
    actif?: boolean;
  }): Promise<any> {
    try {
      const response = await api.post("/api/auth/register", {
        ...userData,
        password: userData.mot_de_passe
      });
      return response.data;
    } catch (error: any) {
      throw this.handleError(error, "Erreur lors de l'inscription");
    }
  }

  static async logout(): Promise<void> {
    try {
      await api.post("/api/auth/logout");
    } finally {
      this.currentUser = null;
      this.sessionInitialized = true;
      this.clearAuthData();
      window.dispatchEvent(new Event("auth-change"));
      if (window.location.pathname !== "/") {
        window.location.href = "/";
      }
    }
  }

  static async getProfile(): Promise<User> {
    try {
      const response = await api.get("/api/auth/me");
      const data = response.data as ApiResponse<User>;
      const profileUser = data.user || data.data;
      if (!data.success || !profileUser) {
        throw new Error(data.message || "Profil non trouvé");
      }
      return this.mapUser(profileUser);
    } catch (error: any) {
      throw this.handleError(error, "Erreur lors du chargement du profil");
    }
  }

  static async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    const validation = validatePassword(newPassword);
    if (!validation.valid) {
      throw new Error(validation.error!);
    }
    try {
      const response = await api.post("/api/auth/change-password", {
        oldPassword,
        newPassword,
      });
      const data = response.data as ApiResponse;
      if (!data.success) {
        throw new Error(data.error || "Échec du changement de mot de passe");
      }
    } catch (error: any) {
      throw this.handleError(error, "Erreur lors du changement de mot de passe");
    }
  }

  static async getConnectionHistory(page = 1, limit = 20): Promise<{ data: any[]; meta?: { page: number; limit: number; total: number } }> {
    try {
      const response = await api.get("/api/auth/connection-history", { params: { page, limit } });
      return response.data;
    } catch (error: any) {
      throw this.handleError(error, "Erreur lors du chargement de l'historique de connexion");
    }
  }

  private static mapUser(user: any): User {
    return {
      id: user.id_admin || user.id,
      nom: user.nom,
      prenom: user.prenom,
      email: user.email,
      role: user.role,
      actif: user.statut === 'actif' || user.actif === true,
      module: this.parseModules(user.module),
      created_at: user.date_creation || user.created_at,
      updated_at: user.updated_at,
    };
  }

  static getCurrentUser(): User | null {
    return this.currentUser;
  }

  static isAuthenticated(): boolean {
    return this.sessionInitialized && !!this.currentUser;
  }

  static getAccessToken(): string | null {
    return localStorage.getItem('auth-token') || sessionStorage.getItem('auth-token');
  }

  static hasRole(requiredRole: UserRoleType | UserRoleType[]): boolean {
    const user = this.getCurrentUser();
    if (!user) return false;
    const userRole = String(user.role || '').trim().toLowerCase();
    if (userRole === UserRole.ADMIN) return true;
    const roles = (Array.isArray(requiredRole) ? requiredRole : [requiredRole])
      .map((role) => String(role).trim().toLowerCase());
    return roles.includes(userRole);
  }

  private static clearAuthData(): void {
    for (const key of ['auth-token', 'refresh-token', 'auth-session', 'token', 'user-data', 'user', 'rememberMe']) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  }

  private static readCachedUser(): User | null {
    try {
      const serialized = localStorage.getItem('user-data') || sessionStorage.getItem('user-data');
      if (!serialized) return null;
      const user = JSON.parse(serialized);
      if (!user || typeof user !== 'object' || !user.role || !(user.id || user.id_admin)) return null;
      return this.mapUser(user);
    } catch {
      return null;
    }
  }

  private static saveCachedUser(user: User): void {
    try {
      const storage = localStorage.getItem('auth-token') ? localStorage : sessionStorage;
      storage.setItem('user-data', JSON.stringify(user));
    } catch {
      // L'authentification serveur reste prioritaire si le stockage navigateur est indisponible.
    }
  }

  static getRedirectPath(): string {
    const user = this.getCurrentUser();
    if (!user) return "/login";

    const role = user.role?.toLowerCase();
    if (role === 'admin') {
      return "/dashboard";
    }

    if (user.module && Array.isArray(user.module) && user.module.length > 0) {
      return `/${user.module[0]}`;
    }

    switch (role) {
      case 'caissier':
      case 'caisse':
        return "/finances";
      case 'stock_manager':
        return "/stock";
      case 'receptioniste':
        return "/hotel";
      case 'cuisine':
        return "/restaurant";
      case 'water':
      case 'hotesse':
        return "/bar";
      case 'housekeeping':
        return "/hotel";
      default:
        return "/dashboard";
    }
  }

  private static handleError(error: any, defaultMessage: string): Error {
    if (error.code === "ERR_NETWORK") {
      return new Error("Impossible de se connecter au serveur. Vérifiez que le backend est démarré sur le port 4000.");
    }
    const resData = error.response?.data;
    if (resData) {
      const errField = resData.error || resData.message;
      if (errField) {
        if (typeof errField === 'string') return new Error(errField);
        if (typeof errField === 'object') {
          const values = Object.values(errField).flat();
          return new Error(values.join(', ') || JSON.stringify(errField));
        }
      }
    }
    switch (error.response?.status) {
      case 401:
        return new Error("Identifiants invalides ou mot de passe incorrect.");
      case 403:
        return new Error("Accès interdit.");
      default:
        return new Error(error.message || defaultMessage);
    }
  }
}

export default AuthService;
