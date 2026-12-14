/** Shared model ids (audit finding 28).
 * These ids used to be repeated as string literals across the router, the Groq lanes, the dedicated
 * agent path, the vision judge and the model lab, so renaming one meant finding every copy by hand.
 * Every module now imports the id from here. This file only names models; it does not claim that a
 * model is available, free or working: availability is decided at runtime by the router and probes. */
export const GPT_OSS_120B='openai/gpt-oss-120b';
export const GPT_OSS_20B='openai/gpt-oss-20b';
export const QWEN_GROQ_27B='qwen/qwen3.8-27b';
export const MISTRAL_LARGE_4='mistralai/mistral-large-4-1t-a52b';
export const GLM_FLASH='z-ai/glm-5.3-flash';
export const NEMOTRON_ULTRA='nvidia/nemotron-3-ultra-550b-a55b';
export const NEMOTRON_LIGHTNING='nvidia/nemotron-3.5-lightning-30b-a3b';
export const NEMOTRON_SUPER_VL='nvidia/nemotron-3.5-super-vl-120b-a12b';
export const LLAMA_VISION_11B='meta/llama-3.2-11b-vision-instruct';
export const EMBED_3_1B='nvidia/nemotron-3-embed-1b';
export const EMBED_35_1B='nvidia/nemotron-3.5-embed-1b';
export const EMBED_35_8B='nvidia/nemotron-3.5-embed-8b';
export const RIVA_TRANSLATE='nvidia/riva-translate-4b-instruct-v2';

export const SHARED_MODEL_IDS=Object.freeze({GPT_OSS_120B,GPT_OSS_20B,QWEN_GROQ_27B,MISTRAL_LARGE_4,GLM_FLASH,NEMOTRON_ULTRA,NEMOTRON_LIGHTNING,NEMOTRON_SUPER_VL,LLAMA_VISION_11B,EMBED_3_1B,EMBED_35_1B,EMBED_35_8B,RIVA_TRANSLATE});
