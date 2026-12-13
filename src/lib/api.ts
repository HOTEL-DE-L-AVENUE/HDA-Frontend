import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || (import.meta.env.PROD ? window.location.origin : "http://localhost:4000"),
  timeout: 30000,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

// Message d'erreur renvoyé par l'API. Le serveur répond { success: false, error: { message } }
// (utils/apiResponse.js) ; data.message est gardé pour les anciennes routes.
export const apiMessage = (err: any): string | undefined => err?.response?.data?.error?.message || err?.response?.data?.message;

export default api;
