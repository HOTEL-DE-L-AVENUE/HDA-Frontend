// src/lib/api.ts
import axios from "axios";

declare module "axios" {
  export interface AxiosRequestConfig {
    _retry?: boolean;
  }
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:4000",
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("auth-token") || sessionStorage.getItem("auth-token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Intercepteur réponse (gestion du refresh token)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !["/api/auth/login", "/api/auth/register", "/api/auth/logout", "/api/auth/refresh-token"]
        .some((path) => originalRequest.url?.includes(path))
    ) {
      originalRequest._retry = true;
      try {
        const refreshToken = localStorage.getItem("refresh-token") || sessionStorage.getItem("refresh-token");
        if (!refreshToken) throw new Error("Aucun refresh token disponible");

        const response = await api.post("/api/auth/refresh-token", { refreshToken });
        const newToken = response.data?.data?.token || response.data?.token;
        if (!newToken) throw new Error("Nouveau jeton manquant");

        const tokenStorage = localStorage.getItem("refresh-token") ? localStorage : sessionStorage;
        tokenStorage.setItem("auth-token", newToken);
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        for (const key of ["auth-token", "refresh-token", "auth-session", "token", "user-data", "user", "rememberMe"]) {
          localStorage.removeItem(key);
          sessionStorage.removeItem(key);
        }
        window.dispatchEvent(new Event("auth-change"));
        if (window.location.pathname !== "/") {
          window.location.href = "/";
        }
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }

);

// Message d'erreur renvoyé par l'API. Le serveur répond { success: false, error: { message } }
// (utils/apiResponse.js) ; data.message est gardé pour les anciennes routes.
export const apiMessage = (err: any): string | undefined => err?.response?.data?.error?.message || err?.response?.data?.message;

export default api;