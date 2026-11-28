import { GoogleGenAI } from "@google/genai";

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function getGeminiServerClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY_MISSING");
    }

    if (cachedClient && cachedKey === apiKey) {
        return cachedClient;
    }

    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
        apiKey,
        httpOptions: {
            headers: {
                "User-Agent": "aistudio-build",
            },
        },
    });
    return cachedClient;
}
