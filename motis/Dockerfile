# syntax=docker/dockerfile:1.7
FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf AS base

FROM base AS builder
ARG MOTIS_VERSION=2.11.4
ADD --checksum=sha256:b521bb29c961a3b994ff4dac663778ba64fee7b4cfaf3f2b20ff1d5e1d15e0dc \
    https://github.com/motis-project/motis/releases/download/v${MOTIS_VERSION}/motis-linux-amd64.tar.bz2 /tmp/motis.tar.bz2
ADD --checksum=sha256:324ca3676cf7b59f0edb0fa2d8b4327957e8241c6782fc4bd812804bee30fe4f \
    https://raw.githubusercontent.com/motis-project/motis/v${MOTIS_VERSION}/LICENSE /tmp/MOTIS.txt
RUN tar -xjf /tmp/motis.tar.bz2 -C / ./motis && \
    /motis --version
RUN apk add --no-cache bash ca-certificates coreutils curl python3 unzip wget

WORKDIR /import
COPY motis/config.yml ./config.yml
COPY motis/fetch-inputs.sh /usr/local/bin/fetch-motis-inputs
COPY motis/*.py /usr/local/lib/motis/
COPY motis/snapshots/*.zip /usr/local/lib/motis/snapshots/
RUN chmod 0755 /usr/local/bin/fetch-motis-inputs \
      /usr/local/lib/motis/prepare_feeds.py && \
    python3 -m unittest discover -s /usr/local/lib/motis -p 'test_*.py'

FROM builder AS timetable
RUN fetch-motis-inputs && \
    cp jp_japan-rail.source.gtfs.zip jp_japan-rail.gtfs.zip && \
    python3 /usr/local/lib/motis/enrich_rail_shapes.py \
      jp_japan-rail.gtfs.zip N02-25_GML.zip && \
    sha256sum jp_japan-rail.gtfs.zip >> input-sha256.txt && \
    /motis import && \
    cp input-sha256.txt input-sources.tsv data/ && \
    if test -s input-failures.txt; then cp input-failures.txt data/; fi

FROM base
RUN apk add --no-cache ca-certificates curl && \
    addgroup -S motis && \
    adduser -S motis -G motis && \
    mkdir -p /data /licenses && \
    chown motis:motis /data
COPY --from=builder /motis /motis
COPY --from=builder --chmod=0644 /tmp/MOTIS.txt /licenses/MOTIS.txt
COPY --from=timetable --chown=motis:motis /import/data/ /data/
RUN printf '%s\n' \
      'This image uses National Land Numerical Information Railway Data N02-25 from MLIT, Japan.' \
      'Source: https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html' \
      'PaceNotes modifies the source geometry to create GTFS shape records.' \
      'Terms: https://nlftp.mlit.go.jp/ksj/other/agreement_01.html' \
      > /licenses/MLIT-N02.txt
COPY docs/routes.md /licenses/ROUTES.md

EXPOSE 8080
USER motis
HEALTHCHECK --interval=10s --timeout=5s --retries=12 \
  CMD ["/usr/bin/curl", "--fail", "--silent", "http://127.0.0.1:8080/api/v1/health"]
CMD ["/motis", "server", "/data"]
