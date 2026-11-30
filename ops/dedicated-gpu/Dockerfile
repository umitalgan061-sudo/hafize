# Dedicated GPU only. Never deploy this on Render Free / ZeroGPU.
FROM ghcr.io/ggml-org/llama.cpp:server-cuda
USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/* && mkdir -p /models /opt/hafize && chown -R 1000:1000 /models /opt/hafize
COPY --chown=1000:1000 start.sh /opt/hafize/start.sh
USER 1000
ENV HOME=/opt/hafize
EXPOSE 7860
ENTRYPOINT ["/bin/sh","/opt/hafize/start.sh"]
