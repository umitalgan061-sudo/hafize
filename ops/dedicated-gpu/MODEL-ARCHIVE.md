# Hafize cloud model archive: Gemma + Qwen 80B
Target private bucket: umitalgan/hafize-models. This is storage, not GPU compute. 
The main-only Hafize model storage workflow attempts a server-side Xet copy of the four Gemma files and one Qwen3-Next-80B-A3B-Instruct Q4_K_M file. It checks source metadata and destination size/Xet hash, refuses mismatched existing objects and caps projected bucket size at 90 decimal GB. The account-wide private quota includes other repositories and buckets; check remaining account capacity in Hugging Face settings. The job does not provision paid resources. Do not infer success from CI or merge; require ARCHIVE_COMPLETE files=5 in the actual storage run.
 
Qwen source pinned at 82deff9b2835905bf54935b91e71ea071803af81; SHA256 f73551b55e3796526c37772c96227151fa11af328802b8f9865d635104e280fd. https://huggingface.co/unsloth/Qwen3-Next-80B-A3B-Instruct-GGUF/blob/82deff9b2835905bf54935b91e71ea071803af81/Qwen3-Next-80B-A3B-Instruct-Q4_K_M.gguf
Published size approximately 48.5 GB. Total archive estimated 86.0 GB; job uses actual byte counts.
 
Compute remains a separate approval gate. Keep the existing Gemma 26B CUDA profile unchanged. Prefer 80 GB A100 or 96 GB RTX PRO 6000 for Qwen 80B at Q4 with headroom; 48 GB GPU may not fit weights plus runtime/context buffers. Do not assume two large models fit simultaneously. Request additional grant hardware only as optional escalation; no grant or 24/7 availability has been confirmed. Validate model load, authenticated streaming, correct alias, Turkish quality, latency and throughput before routing traffic. No paid provisioning or automatic upgrade. NVIDIA fallback stays unchanged.

## Transfer repair
Run 46384685205 failed before any Qwen copy: the previous Bartowski source returned no Xet file metadata. Replace with the Unsloth Q4_K_M release above, pin published SHA256 and Xet hash cfd1e841d13bc6ee381c1836108248bd604628fdd939d0978279db5e2d09b6cd. Pin both remaining Gemma revisions to the metadata from the prior run; retain all four existing Gemma objects. No local download fallback. Verify the actual archive run before claiming success.
