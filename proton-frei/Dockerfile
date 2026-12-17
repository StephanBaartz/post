# Proton ohne Bezahltarif: hydroxide (freie Proton-Brücke von emersion, spricht direkt mit der Proton-Schnittstelle),
# gesteuert über steuerung.py – nur für Post, nur 127.0.0.1.
FROM golang:1.26-bookworm AS bau
ARG STAND=02b3b6c
RUN git clone https://codeberg.org/emersion/hydroxide.git /src && cd /src && git checkout ${STAND} \
 && CGO_ENABLED=0 go build -trimpath -o /hydroxide ./cmd/hydroxide
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 && rm -rf /var/lib/apt/lists/*
COPY --from=bau /hydroxide /usr/local/bin/hydroxide
COPY steuerung.py /steuerung.py
EXPOSE 1143 1025 8080
CMD ["python3", "-u", "/steuerung.py"]
